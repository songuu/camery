import {useEffect,useRef,useState} from 'react';
import {ApiError,type ApiClient,type Identity} from '../../api.js';
import type {GenerationTaskSnapshot} from '@camery/ir/generation-tasks';
import type {GenerationTaskEventCursor,GenerationTaskEventHint} from '@camery/ir/generation-task-events';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {newAnchorId} from '../../anchor-library-file.js';
import {assertTaskSnapshotContinues} from '../generation/generation-task-data.js';
import {startTaskEventState,reduceTaskEvent} from './event-reducer.js';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;snapshot:GenerationTaskSnapshot|null;online:boolean;canStart:()=>boolean;onSnapshot:(value:GenerationTaskSnapshot)=>void;onDenied:()=>void}
type Phase='idle'|'syncing'|'connected'|'reconnecting'|'paused'|'denied';
type Status={key:string;phase:Phase;window:number;failures:number;lastMessage:string|null;notice:string;events:GenerationTaskEventHint[]};
const MAX_WINDOWS=12,MAX_FAILURES=4;
function delay(ms:number,signal:AbortSignal){return new Promise<boolean>(resolve=>{const stop=()=>{clearTimeout(timer);resolve(false);},timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve(true);},ms);if(signal.aborted){stop();return;}signal.addEventListener('abort',stop,{once:true});});}

/** Explicit bounded following. Every reconnect reads an authorized snapshot before consuming another event window. */
export function useTaskEventStream(props:Props){
  const {client,identity,generation,projectId,active,blocked,snapshot,online}=props,scope=identity&&projectId?{tenantId:identity.tenantId,projectId,authorId:identity.userId}:null,key=JSON.stringify([scope,generation,active,online,snapshot?[snapshot.job.generationId,snapshot.job.operationId,snapshot.job.requestDigest]:null]),live=useRef({...props,scope,key});live.current={...props,scope,key};
  const alive=useRef(false),control=useRef<{controller:AbortController;key:string;client:ApiClient}|null>(null),[status,setStatus]=useState<Status>({key,phase:'idle',window:0,failures:0,lastMessage:null,notice:'尚未订阅。',events:[]});
  function stop(notice='已停止本地订阅；原任务、归档和费用不变。'){control.current?.controller.abort();control.current=null;if(alive.current)setStatus(old=>({...old,key:live.current.key,phase:'paused',notice}));}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;control.current?.controller.abort();control.current=null;};},[]);
  useEffect(()=>{stop();setStatus({key,phase:'idle',window:0,failures:0,lastMessage:null,notice:'来源范围已确认；订阅须明确开始。',events:[]});},[client,key]);
  useEffect(()=>{if(blocked||!active)stop('当前操作已暂停本地订阅；恢复订阅须明确开始。');},[blocked,active]);
  function current(ticket:NonNullable<typeof control.current>){const now=live.current;return alive.current&&control.current===ticket&&!ticket.controller.signal.aborted&&now.client===ticket.client&&now.key===ticket.key&&now.active&&!now.blocked&&now.canStart();}
  async function start(){const now=live.current;if(!alive.current||!now.client||!now.scope||!now.snapshot||!now.online||!now.active||now.blocked||!now.canStart()||!jsonEqual(now.snapshot.scope,now.scope)||control.current)return;const ticket={controller:new AbortController(),key:now.key,client:now.client};control.current=ticket;const signal=ticket.controller.signal,owner=now.scope,original=now.snapshot.job,identity={tenantId:owner.tenantId,userId:owner.authorId};let baseline=now.snapshot,cursor:GenerationTaskEventCursor|null=null,failures=0;
    const update=(patch:Partial<Status>)=>{if(current(ticket))setStatus(old=>({...old,key:ticket.key,...patch}));};
    try{for(let window=1;window<=MAX_WINDOWS&&current(ticket);window++){
      update({phase:'syncing',window,failures,notice:'先读取原任务授权快照，再接续事件窗口。'});
      try{
        const fresh=await ticket.client.readGenerationTaskSnapshot(owner.projectId,{generationId:original.generationId},identity,signal);if(!current(ticket))return;assertTaskSnapshotContinues(baseline,fresh);baseline=fresh;live.current.onSnapshot(fresh);
        const sessionId=newAnchorId();let state=startTaskEventState(sessionId,baseline,cursor),ended=false;
        await ticket.client.streamGenerationTaskEvents(owner.projectId,{generationId:original.generationId,sessionId,...(cursor?{cursor}:{})},identity,frame=>{
          if(!current(ticket))throw new ApiError('CANCELLED');const next=reduceTaskEvent(state,frame);state=next;if(next.denied){live.current.onDenied();throw new ApiError('FORBIDDEN');}if(next.needsSync)throw new ApiError('EVENT_RESYNC_REQUIRED');if(next.sequence!==frame.sequence)return;
          cursor=next.cursor;if(frame.kind==='snapshot'||frame.kind==='change'){baseline=next.snapshot;live.current.onSnapshot(next.snapshot);}if(frame.kind==='end')ended=true;
          update({phase:'connected',lastMessage:new Date().toISOString(),events:next.events,notice:frame.kind==='snapshot'&&frame.reason!=='connected'?'游标已失效或历史提示超出窗口，已用授权快照重同步。':frame.kind==='heartbeat'?'事件连接有心跳；原任务状态未变化。':'已接收原任务状态；各维度以完整授权快照为准。'});
        },signal);
        if(!current(ticket))return;if(!ended)throw new ApiError('NETWORK_FAILED');failures=0;update({phase:'reconnecting',failures,notice:'本次有界窗口结束，正在重读快照后接续。'});if(!await delay(250,signal))return;
      }catch(problem){if(!current(ticket))return;const code=problem instanceof ApiError?problem.code:'';
        if(code==='FORBIDDEN'||code==='UNAUTHENTICATED'||code==='PRINCIPAL_BINDING_MISSING'||code==='PROJECT_BINDING_MISSING'){live.current.onDenied();setStatus(old=>({...old,key:ticket.key,phase:'denied',notice:'当前读取授权已失效，已停止订阅并清除任务可见快照；重新读取须获得当前授权。',events:[]}));return;}
        failures++;if(code==='CONFLICT'||code==='BAD_RESPONSE'||code==='EVENT_RESYNC_REQUIRED')cursor=null;
        if(failures>=MAX_FAILURES){update({phase:'paused',failures,notice:'连续读取未确认，已暂停自动重连；所持快照保留原观察时间，请明确重读后继续。'});return;}
        update({phase:'reconnecting',failures,notice:code==='EVENT_RESYNC_REQUIRED'?'事件重复冲突、乱序或缺口需要快照校准；即将重新读取原任务。':'读取暂时断开；保留原任务与快照，退避后先重读快照，不重提任务。'});if(!await delay(Math.min(8000,1000*2**(failures-1)),signal))return;
      }
    }
    update({phase:'paused',notice:'本轮12个有界窗口已结束；原任务继续由服务器处理，可明确再次订阅。'});
    }finally{if(control.current===ticket){control.current=null;if(alive.current)setStatus(old=>old.phase==='connected'||old.phase==='syncing'||old.phase==='reconnecting'?{...old,phase:'paused'}:old);}}
  }
  const shown=status.key===key?status:{key,phase:'idle' as const,window:0,failures:0,lastMessage:null,notice:'尚未订阅当前任务。',events:[]},running=!!control.current&&control.current.key===key&&control.current.client===client,disabled=!active||blocked||!client||!scope||!snapshot||!online||!props.canStart();
  const pane=<section className="generation-task-stream" aria-label="任务事件与快照重同步"><header><span>EVENTS / AUTHORITATIVE SNAPSHOT</span><h4>跟随原任务，断线先校准</h4><p>订阅只读原账本，不触发生成、对账、归档或费用动作。重复和旧事件不回退状态，心跳不是新任务进展。</p></header><button type="button" disabled={disabled||running} onClick={()=>{void start();}}>明确订阅／重连当前原任务</button><button type="button" disabled={!active||!running} onClick={()=>stop()}>停止本地订阅（不取消任务）</button><p role="status">{shown.notice}</p><p>窗口 {shown.window}/{MAX_WINDOWS} · 连续中断 {shown.failures}/{MAX_FAILURES} · 最近收到消息 {shown.lastMessage??'尚无'}</p>{shown.events.length>0&&<details><summary>原 durable 事件提示（最多32条，不作为独立执行事实）</summary><ol>{shown.events.map(event=><li key={event.id}>{event.id} · {event.action}</li>)}</ol></details>}{!online&&<p>须先读取当前原任务的服务端快照；历史观察文件不会自动发起订阅。</p>}<p>每次接续都先授权读取快照。本轮最多12个窗口、连续4次读取失败后暂停；手动切任务、切身份或关闭此视图会停止旧订阅。</p></section>;
  return {pane,running,isRunning:()=>!!control.current&&control.current.key===live.current.key&&control.current.client===live.current.client,stop};
}
