import {useEffect,useRef,useState} from 'react';
import {ApiClient,ApiError,type Identity} from './api.js';
import {captureBlockingReadbackAddress,captureBlockingAdoptedHistory,blockingReadbackResult,type BlockingReadbackTarget,type BlockingReadbackResult} from './blocking-plan-readback.js';
import {captureBlockingFormalView,type BlockingFormalView} from './blocking-plan-read.js';
import {BlockingPlanSnapshot,BlockingPlanReview} from './BlockingPlanReview.js';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean}
type View=ReturnType<typeof captureBlockingAdoptedHistory>&{epoch:number};
type FormalView=BlockingFormalView&{epoch:number;readback?:{target:BlockingReadbackTarget;result:BlockingReadbackResult}};
const readbackMessages:Record<BlockingReadbackResult,string>={same_version:'本次正式体与原 adopted 回执的完整布局版本一致。',later_version:'同一布局已有后续正式版本，原采用版本仍需沿原正式历史另读。',different_identity:'本场当前正式布局使用另一身份，没有把它作为原采用布局。',not_current:'本次正式快照中，本场没有活动布局；原 adopted 回执仍属于原事务。'};
const scopeKey=(scope:BlockingReadbackTarget['scope'])=>JSON.stringify([scope.tenantId,scope.userId,scope.projectId]);
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({BAD_RESPONSE:'正式布局、历史或原采用回执未对应同一对象和读取版本，上次结果保留。',SNAPSHOT_STALE:'正式快照已变化，请明确重读。',WRITE_VERSION_CONFLICT:'正式写版本已变化，请明确重读。',NOT_FOUND:'此场次或原布局的正式记录暂不可读取，上次结果保留。',SCHEMA_UPGRADE_REQUIRED:'本次正式读取需要 v0.9 原生项目。',INPUT_LIMIT:'完整正式记录超过读取预算，没有截断。'} as Record<string,string>)[code]??'本次正式读取未完成；原稿、原请求和上次读取保留。';}

/** This read-only owner cannot replace the creative draft, replay a preparation, or make an adoption decision. */
export function useBlockingPlanReader({client,identity,generation,projectId,active,blocked}:Props){
  const scope=identity&&projectId?JSON.stringify([identity.tenantId,identity.userId,projectId]):null,key=JSON.stringify([scope,generation]);
  const live=useRef({key,client,scope,active,blocked,epoch:0});if(live.current.key!==key||live.current.client!==client)live.current={key,client,scope,active,blocked,epoch:live.current.epoch+1};else live.current={...live.current,scope,active,blocked};
  const epoch=live.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null);
  const [view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),shown=view?.epoch===epoch?view:null;
  const [formal,setFormal]=useState<FormalView|null>(null),shownFormal=formal?.epoch===epoch?formal:null;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setView(null);setFormal(null);setBusy(false);setError('');},[epoch]);
  useEffect(()=>{if(!active||blocked){operation.current?.controller.abort();operation.current=null;setBusy(false);}},[active,blocked]);
  function begin(){const now=live.current;if(!alive.current||!now.active||now.blocked||!now.client||!now.scope||operation.current)return null;const ticket={epoch:now.epoch,controller:new AbortController(),client:now.client,scope:now.scope};operation.current=ticket;setBusy(true);setError('');return ticket;}
  function current(ticket:NonNullable<ReturnType<typeof begin>>){const now=live.current;return alive.current&&operation.current===ticket&&now.epoch===ticket.epoch&&now.client===ticket.client&&now.scope===ticket.scope&&now.active&&!now.blocked&&!ticket.controller.signal.aborted;}
  function finish(ticket:NonNullable<ReturnType<typeof begin>>){if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  async function read(sceneId:string,nativeProjectId:string,input?:BlockingReadbackTarget){
    const ticket=begin();if(!ticket)return;
    try{
      const target=input?captureBlockingReadbackAddress(input):undefined;
      if(target&&(scopeKey(target.scope)!==ticket.scope||target.sceneId!==sceneId||target.nativeProjectId!==nativeProjectId))throw new ApiError('BAD_RESPONSE');
      const head=await ticket.client.getWorkbenchState(projectId,ticket.controller.signal);if(!current(ticket))return;
      if(head.projectKey!==projectId||head.projectId!==nativeProjectId)throw new ApiError('BAD_RESPONSE');if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
      const snapshot=await ticket.client.readWorkbenchSnapshot(projectId,{collection:'blocking_plans',sceneId,expectedRevision:head.snapshotRevision,limit:2},ticket.controller.signal);if(!current(ticket))return;
      const value=captureBlockingFormalView(head,sceneId,snapshot);setFormal({...value,epoch:ticket.epoch,...(target?{readback:{target,result:blockingReadbackResult(target,value)}}:{})});
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function readAdoptedVersion(input:BlockingReadbackTarget){
    const ticket=begin();if(!ticket)return;
    try{
      const target=captureBlockingReadbackAddress(input);if(scopeKey(target.scope)!==ticket.scope)throw new ApiError('BAD_RESPONSE');
      const head=await ticket.client.getWorkbenchState(target.scope.projectId,ticket.controller.signal);if(!current(ticket))return;
      if(head.projectKey!==target.scope.projectId||head.projectId!==target.nativeProjectId||head.snapshotRevision<target.observedSnapshotRevision||head.writeVersion<target.observedWriteVersion)throw new ApiError('BAD_RESPONSE');
      if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
      const response=await ticket.client.readWorkbenchObjectHistory(target.scope.projectId,'blocking_plans',target.plan.id,{expectedRevision:head.snapshotRevision,version:target.plan.version,limit:1},ticket.controller.signal);if(!current(ticket))return;
      setView({...captureBlockingAdoptedHistory(head,target,response),epoch:ticket.epoch});
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  const disabled=!active||blocked||busy||!client;
  const pane=<section className="blocking-plan-formal" style={{display:active?'block':'none'}} aria-label="正式布局与原采用历史"><h3>正式布局与历史回看</h3><p>当前正式体、原采用历史、本地布局与原请求分别保留；页面不会自动换来源或改坐标。</p>{shownFormal&&<section aria-label="本次读取的当前正式布局">
    <h4>本场当前正式布局</h4><p>场次 {shownFormal.sceneId} · 本次读取快照／写版本 {shownFormal.head.snapshotRevision}/{shownFormal.head.writeVersion}</p><button type="button" disabled={disabled} onClick={()=>{void read(shownFormal.sceneId,shownFormal.head.projectId,shownFormal.readback?.target);}}>明确重读本场最新正式布局</button>
    {shownFormal.readback&&<aside><p>原候选 {shownFormal.readback.target.candidateId} · 原布局 {shownFormal.readback.target.plan.id} / v{shownFormal.readback.target.plan.version}</p><p role="status">{readbackMessages[shownFormal.readback.result]}</p></aside>}
    {shownFormal.plan?<><BlockingPlanSnapshot plan={shownFormal.plan}/><details><summary>完整当前正式布局与原来源</summary><pre>{JSON.stringify(shownFormal.plan,null,2)}</pre></details></>:<p>本次完整正式读取中，本场没有活动布局；本地稿或候选不计为正式布局。</p>}
    {shownFormal.plan&&shownFormal.readback&&shownFormal.plan.id===shownFormal.readback.target.plan.id&&<details><summary>与原采用布局的完整对照</summary><BlockingPlanReview input={{id:shownFormal.plan.id,kind:'replace',before:shownFormal.readback.target.plan,after:shownFormal.plan}}/></details>}
    <p>布局保留自身原固定来源，此读取不判定导演／场景参考来源现在仍有效。继续修订需在原目录明确选择本次来源。</p>
  </section>}{shown&&<section aria-label="原采用布局的正式历史记录"><h4>原采用布局 · 正式历史</h4>
    <p>原候选 {shown.target.candidateId} · 原请求 {shown.target.applicationId}</p><p>原布局 {shown.plan.id} / v{shown.plan.version} · 前版 {shown.record.parentVersion===null?'无':`v${shown.record.parentVersion}`}</p><p>写入正式快照 {shown.record.snapshotRevision} · 变更 {shown.record.changeId} · 本次读取快照／写版本 {shown.head.snapshotRevision}/{shown.head.writeVersion}</p>
    <p role="status">完整历史正文与原采用布局一致。该记录不表示布局现在仍活动，也不表示其原导演／场景来源仍有效。</p><BlockingPlanSnapshot plan={shown.plan}/><details><summary>完整正式历史正文与原来源</summary><pre>{JSON.stringify(shown.record,null,2)}</pre></details><button type="button" disabled={disabled} onClick={()=>{void readAdoptedVersion(shown.target);}}>明确重读原采用布局历史</button>
  </section>}{busy&&<p role="status">正在读取完整正式布局或原采用历史…</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}<p>正式读取不改写原稿，不发起候选准备或采用。</p></section>;
  return {pane,busy,read,readAdoptedVersion};
}
