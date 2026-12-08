import {useEffect,useMemo,useRef,useState} from 'react';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiClient,ApiError,type Identity} from './api.js';
import {captureDirectorFormalView,captureDirectorHistory,captureDirectorLatestScene,directorSourceChanges,type DirectorFormalView} from './director-plan-read.js';
import {DirectorPlanStatement} from './DirectorPlanStatement.js';
import {DirectorPlanHistory} from './DirectorPlanHistory.js';
import {captureDirectorAdoptedHistory,directorReadbackResult,type DirectorReadbackTarget,type DirectorReadbackResult} from './director-plan-readback.js';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;editBlocked:boolean;onDraft:(value:DirectorFormalView)=>void}
type Readback={target:DirectorReadbackTarget;result:DirectorReadbackResult};
type View=DirectorFormalView&{epoch:number;readback?:Readback};
type Position={cursor?:string;beforeVersion?:number};
type History={view:View;page:ReturnType<typeof captureDirectorHistory>;positions:Position[];index:number};
type AdoptedHistory=ReturnType<typeof captureDirectorAdoptedHistory>&{epoch:number};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({SNAPSHOT_STALE:'正式快照已变化，请明确重读本场。原稿和上次读取保留。',WRITE_VERSION_CONFLICT:'正式写版本已变化，请明确重读本场。',CONFLICT:'来源版本已变化，请明确重读；没有改写本地稿。',NOT_FOUND:'此场次或正式导演对象的历史已不可读取。',BAD_RESPONSE:'正式对象、来源或历史未对应同一快照，未替换上次读取。',SCHEMA_UPGRADE_REQUIRED:'请先完成 v0.9 原生项目升级。',INPUT_LIMIT:'完整正式对象或历史超过读取预算，没有截断。'} as Record<string,string>)[code]??'本次正式读取未完成，上次读取和本地稿保留。';}

function DirectorReadbackNotice({value}:{value:Readback}){
  const {target,result}=value;
  const text:Record<DirectorReadbackResult,string>={same_version:'本次正式体与原 adopted 回执中的完整导演版本一致。',later_version:'同一导演身份已有后续正式版本。当前正文是后续修订，原采用版本可沿此对象的正式历史另读。',different_identity:'本场当前正式阐述使用另一身份，没有把它当成原采用对象。',not_current:'本次正式快照中已无此场的活动导演阐述，原 adopted 回执仍属于原事务。'};
  return <aside className="director-readback-notice" aria-label="原采用版本正式回看"><h4>对照原采用版本</h4><p>原候选 {target.candidateId} · 原请求 {target.applicationId}</p><p>原导演对象 {target.plan.id} / v{target.plan.version} · 回执读取快照／写版本 {target.observedSnapshotRevision}/{target.observedWriteVersion}</p><p role="status">{text[result]}</p><p>这是本次正式读取与原回执的对照；原稿、原请求和候选决定均未更改。</p></aside>;
}

function DirectorAdoptedHistory({value,disabled,onReload}:{value:AdoptedHistory;disabled:boolean;onReload:()=>void}){
  return <section className="director-readback-notice" aria-label="原采用版本的正式历史记录"><h4>原采用版本 · 正式历史记录</h4>
    <p>原候选 {value.target.candidateId} · 原请求 {value.target.applicationId}</p><p>导演对象 {value.plan.id} / v{value.plan.version} · 前版 {value.record.parentVersion===null?'无':`v${value.record.parentVersion}`}</p>
    <p>写入正式快照 {value.record.snapshotRevision} · 变更 {value.record.changeId} · 本次历史读取快照／写版本 {value.head.snapshotRevision}/{value.head.writeVersion}</p>
    <p role="status">完整历史正文和写入变更对应原 adopted 回执中的导演版本。当前活动对象及原来源是否仍有效，需分别读取。</p>
    <DirectorPlanStatement plan={value.plan}/><details><summary>完整历史正文、原来源与写入记录</summary><pre>{JSON.stringify(value.record,null,2)}</pre></details>
    <button type="button" disabled={disabled} onClick={onReload}>明确重读原采用版本历史</button><p>此历史读取不替换当前正式回看或本地稿，不以历史来源直接起新稿。</p>
  </section>;
}

/** Read-only ownership is separate so an adoption readback cannot replace a creative draft or original request. */
export function useDirectorPlanReader({client,identity,generation,projectId,active,blocked,editBlocked,onDraft}:Props){
  const scope=identity&&projectId?JSON.stringify([identity.tenantId,identity.userId,projectId]):null,key=JSON.stringify([scope,generation]);
  const live=useRef({key,client,active,blocked,epoch:0,scope});if(live.current.key!==key||live.current.client!==client)live.current={key,client,active,blocked,epoch:live.current.epoch+1,scope};else live.current={...live.current,active,blocked,scope};
  const epoch=live.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null),viewRef=useRef<View|null>(null);
  const editBlockedRef=useRef(editBlocked);editBlockedRef.current=editBlocked;
  const [view,setView]=useState<View|null>(null),[history,setHistory]=useState<History|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [adoptedHistory,setAdoptedHistory]=useState<AdoptedHistory|null>(null),shownAdoptedHistory=adoptedHistory?.epoch===epoch?adoptedHistory:null;
  const shown=view?.epoch===epoch?view:null,shownHistory=history?.view===shown?history:null,changes=useMemo(()=>shown?.plan?directorSourceChanges(shown.plan,shown.context):[],[shown]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;viewRef.current=null;setView(null);setHistory(null);setAdoptedHistory(null);setBusy(false);setError('');},[epoch]);
  useEffect(()=>{if(!active||blocked){operation.current?.controller.abort();operation.current=null;setBusy(false);}},[active,blocked]);
  function begin(){const now=live.current;if(!alive.current||!now.active||now.blocked||!now.scope||!now.client||operation.current)return null;const ticket={epoch:now.epoch,controller:new AbortController(),client:now.client,scope:now.scope};operation.current=ticket;setBusy(true);setError('');return ticket;}
  function current(ticket:NonNullable<ReturnType<typeof begin>>){const now=live.current;return alive.current&&operation.current===ticket&&now.epoch===ticket.epoch&&now.client===ticket.client&&now.scope===ticket.scope&&now.active&&!now.blocked&&!ticket.controller.signal.aborted;}
  function finish(ticket:NonNullable<ReturnType<typeof begin>>){if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  async function read(sceneId:string,nativeProjectId:string,target?:DirectorReadbackTarget){
    const ticket=begin();if(!ticket)return;
    try{
      if(target&&(target.sceneId!==sceneId||target.nativeProjectId!==nativeProjectId||JSON.stringify([target.scope.tenantId,target.scope.userId,target.scope.projectId])!==ticket.scope))throw new ApiError('BAD_RESPONSE');
      const head=WorkbenchStateSchema.parse(await ticket.client.getWorkbenchState(projectId,ticket.controller.signal));if(!current(ticket))return;if(head.projectKey!==projectId||head.projectId!==nativeProjectId)throw new ApiError('BAD_RESPONSE');if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
      const scene=captureDirectorLatestScene(await ticket.client.readWorkbenchObjectHistory(projectId,'scenes',sceneId,{expectedRevision:head.snapshotRevision,limit:1},ticket.controller.signal),head,sceneId);if(!current(ticket))return;
      const [context,snapshot]=await Promise.all([ticket.client.readDirectorSceneContext(projectId,{expectedProjectId:head.projectId,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,scene:{id:scene.id,version:scene.version}},ticket.controller.signal),ticket.client.readWorkbenchSnapshot(projectId,{collection:'director_plans',sceneId,expectedRevision:head.snapshotRevision,limit:2},ticket.controller.signal)]);if(!current(ticket))return;
      if(!jsonEqual(scene,context.scene))throw new ApiError('BAD_RESPONSE');const formal=captureDirectorFormalView(head,sceneId,context,snapshot),value:View={...formal,epoch:ticket.epoch,...(target?{readback:{target,result:directorReadbackResult(target,formal)}}:{})};viewRef.current=value;setView(value);setHistory(null);
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function readHistory(position:Position={},positions:Position[]=[{}],index=0){
    const original=viewRef.current;if(!original?.plan||original.epoch!==live.current.epoch)return;const ticket=begin();if(!ticket)return;
    try{const response=await ticket.client.readWorkbenchObjectHistory(projectId,'director_plans',original.plan.id,{expectedRevision:original.head.snapshotRevision,limit:5,...(position.cursor?{cursor:position.cursor}:{})},ticket.controller.signal);if(!current(ticket)||viewRef.current!==original)return;const page=captureDirectorHistory(response,original,position.beforeVersion);setHistory({view:original,page,positions,index});}catch(problem){if(current(ticket)&&viewRef.current===original)setError(message(problem));}finally{finish(ticket);}
  }
  async function readAdoptedVersion(target:DirectorReadbackTarget){
    const ticket=begin();if(!ticket)return;
    try{
      if(JSON.stringify([target.scope.tenantId,target.scope.userId,target.scope.projectId])!==ticket.scope)throw new ApiError('BAD_RESPONSE');
      const head=WorkbenchStateSchema.parse(await ticket.client.getWorkbenchState(projectId,ticket.controller.signal));if(!current(ticket))return;
      if(head.projectKey!==target.scope.projectId||head.projectId!==target.nativeProjectId||head.snapshotRevision<target.observedSnapshotRevision||head.writeVersion<target.observedWriteVersion)throw new ApiError('BAD_RESPONSE');if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
      const response=await ticket.client.readWorkbenchObjectHistory(projectId,'director_plans',target.plan.id,{expectedRevision:head.snapshotRevision,version:target.plan.version,limit:1},ticket.controller.signal);if(!current(ticket))return;
      const value=captureDirectorAdoptedHistory(head,target,response);setAdoptedHistory({...value,epoch:ticket.epoch});
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  const disabled=!active||blocked||busy||!client;
  function startDraft(){const now=live.current,original=viewRef.current;if(!alive.current||!now.active||now.blocked||!now.client||operation.current||editBlockedRef.current||!original||original.epoch!==now.epoch||!original.head.canWrite||!original.head.actorId)return;onDraft(original);}
  const pane=<section className="director-plan-formal" style={{display:active?'block':'none'}} aria-label="正式导演阐述回看"><h3>正式导演阐述与历史</h3><p>明确读取后展示已采用快照中的对象。此处读取与原稿、原请求分别保留；页面不会自动换成最新版本。</p>{shown?.readback&&<DirectorReadbackNotice value={shown.readback}/>}{shown&&<><p>{shown.context.scene.title} · 最近读取的正式快照／写版本 {shown.head.snapshotRevision}/{shown.head.writeVersion}</p><button type="button" disabled={disabled} onClick={()=>{void read(shown.context.scene.id,shown.head.projectId,shown.readback?.target);}}>明确重读本场最新正式阐述</button><button type="button" disabled={disabled||editBlocked||!shown.head.canWrite||!shown.head.actorId} onClick={startDraft}>{shown.plan?'以此正式对象开始本地修订':'以此正式场次开始本地阐述'}</button>{editBlocked&&<p>先处理现有本地稿或原请求，再从本次正式读取开始新的本地稿。</p>}{shown.plan?<><p>正式对象 {shown.plan.id} · v{shown.plan.version} · 原来源快照 {shown.plan.basedOn.snapshotRevision}</p><DirectorPlanStatement plan={shown.plan}/><p role="status">{changes.length?`原来源有 ${changes.length} 项版本或成员变化；阐述仍保留原来源，请人工判断是否修订。`:'原来源成员与版本在本次正式快照中仍一致。'}</p>{changes.length>0&&<details><summary>来源变化明细</summary><ul>{changes.map(row=><li key={row.id}>{row.id} · 原 {row.originalVersion===null?'未包含':`v${row.originalVersion}`} → 本次 {row.currentVersion===null?'不在本场来源':`v${row.currentVersion}`}</li>)}</ul></details>}<details><summary>完整正式对象与原来源 pin</summary><pre>{JSON.stringify(shown.plan,null,2)}</pre></details><button type="button" disabled={disabled} onClick={()=>{void readHistory();}}>明确读取此正式对象的历史首页</button></>:<p>本次正式快照中，本场尚无导演阐述。候选或本地冻结稿不计为正式对象。</p>}</>}{shownHistory&&<><h4>正式对象历史 · 第 {shownHistory.index+1} 页</h4><p>历史固定在快照 {shownHistory.view.head.snapshotRevision}，每次展示完整记录。</p><DirectorPlanHistory view={shownHistory.view} page={shownHistory.page} disabled={disabled}/><nav aria-label="导演阐述历史分页"><button type="button" disabled={disabled||shownHistory.index===0} onClick={()=>{const index=shownHistory.index-1,position=shownHistory.positions[index];if(position)void readHistory(position,shownHistory.positions.slice(0,index+1),index);}}>上一页历史</button><button type="button" disabled={disabled||!shownHistory.page.nextCursor} onClick={()=>{const cursor=shownHistory.page.nextCursor,last=shownHistory.page.items.at(-1);if(cursor&&last){const position={cursor,beforeVersion:last.ref.version};void readHistory(position,[...shownHistory.positions,position],shownHistory.index+1);}}}>下一页历史</button></nav></>}{shownAdoptedHistory&&<DirectorAdoptedHistory value={shownAdoptedHistory} disabled={disabled} onReload={()=>{void readAdoptedVersion(shownAdoptedHistory.target);}}/>}{busy&&<p role="status">正在读取正式阐述或历史…</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}</section>;
  return {pane,read,readAdoptedVersion,busy,view:shown,getView:()=>{const now=live.current,value=viewRef.current;return alive.current&&now.active&&!now.blocked&&!operation.current&&value?.epoch===now.epoch?value:null;}};
}
