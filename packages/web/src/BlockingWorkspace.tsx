import {useEffect,useRef,useState} from 'react';
import {WorkbenchStateSchema,type WorkbenchState,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {BlockingContextQuerySchema,BlockingPlanSchema,type BlockingPlan} from '@camery/ir/blocking-plan';
import type {BlockingContext} from '@camery/ir/blocking-context';
import {DirectorPlanSchema} from '@camery/ir/director-plan';
import {snapshotJson} from '@camery/methods/json';
import {ApiClient,ApiError,type Identity} from './api.js';
import {newAnchorId} from './anchor-library-file.js';
import {sameAnchorHead} from './anchor-native-catalog.js';
import {BlockingPlanEditor} from './BlockingPlanEditor.js';
import {BlockingCandidateReview} from './BlockingPlanReview.js';
import {useBlockingPlanReader} from './BlockingPlanReader.js';
import {captureBlockingReadbackTarget} from './blocking-plan-readback.js';
import type {AnchorCandidateNavigation} from './anchor-native-pending.js';
import {useNativePlanSubmission,type NativePlanSubmissionAdapter} from './NativePlanSubmission.js';
import {captureBlockingNativePending,captureBlockingCandidate,readBlockingNativePending,exportBlockingNativePending,BLOCKING_PENDING_BYTES,type BlockingNativePending} from './blocking-plan-pending.js';
import {BLOCKING_DRAFT_BYTES,readBlockingDraft,exportBlockingDraft as exportBlockingLocalDraft,type BlockingEditorDraft} from './blocking-plan-draft.js';

export interface BlockingSourceOffer{head:WorkbenchState;scene:{id:string;version:number};root:{id:string;version:number}}
interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;onOpen:()=>void;onCandidate:(value:Omit<AnchorCandidateNavigation,'sequence'>)=>void}
type Draft={id:string;scope:string;actorId:string|null;canWrite:boolean;originalPlan:BlockingPlan|null;context:BlockingContext;restored?:BlockingEditorDraft};
const Pin=BlockingContextQuerySchema.shape.scene;
const submissionAdapter:NativePlanSubmissionAdapter<BlockingNativePending>={label:'站位与机位布局',className:'blocking-native-submission',fileBytes:BLOCKING_PENDING_BYTES,capture:captureBlockingNativePending,read:readBlockingNativePending,export:exportBlockingNativePending,title:entry=>entry.context.screenplay.scene.title,lookup:async(client,entry,signal)=>captureBlockingCandidate(await client.readBlockingPlanPreparation(entry.scope.projectId,entry.command,signal),entry),prepare:async(client,entry)=>captureBlockingCandidate(await client.prepareBlockingPlan(entry.scope.projectId,entry.command),entry)};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({HASH_FAILED:'无法读取原来源摘要，原布局保留。',CONFLICT:'所选场景根、导演阐述或完整来源已过期。请先修订并采用，再从新基线打开；原草稿保留。',SNAPSHOT_STALE:'正式快照已变化，请重新选择原生来源。',NOT_FOUND:'需要此场已采用的导演阐述和正式地点；请先完成导演阐述采用。',BAD_RESPONSE:'返回内容未对应当前场次、导演对象或原生双版本。',INPUT_LIMIT:'完整来源或草稿超过预算，没有截断。',INVALID_REQUEST:'原来源或完整布局稿不符合协议；请使用完整 v2／v3 布局稿。'} as Record<string,string>)[code]??'本次来源读取未完成，没有创建正式对象或生成媒体。';}
/** Kept mounted above keyed catalog panes. One original source remains attached to its local layout. */
export function useBlockingWorkspace({client,identity,generation,projectId,active,blocked,onOpen,onCandidate}:Props){
  const scope=identity&&projectId?JSON.stringify([identity.tenantId,identity.userId,projectId]):null,key=JSON.stringify([scope,generation]),binding=useRef({key,client,scope,active,blocked,epoch:0});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,scope,active,blocked,epoch:binding.current.epoch+1};else binding.current={...binding.current,scope,active,blocked};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null),draftRef=useRef<Draft|null>(null);
  const [draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const reader=useBlockingPlanReader({client,identity,generation,projectId,active,blocked});
  const submission=useNativePlanSubmission({client,identity,generation,projectId,active,blocked,importBlocked:!!draft||busy,onCandidate},{...submissionAdapter,renderCandidate:(entry,value,controls)=><BlockingCandidateReview entry={entry} value={value} readDisabled={controls.disabled||reader.busy} onReadFormal={()=>readFromCandidate(entry,value)} onReadAdoptedVersion={()=>readFromCandidate(entry,value,true)}/>});
  function readFromCandidate(entry:BlockingNativePending,value:WorkbenchCandidateDetail,originalVersion=false){
    const now=binding.current;if(!alive.current||!now.active||now.blocked||!now.client||operation.current||submission.isBusy()||JSON.stringify([entry.scope.tenantId,entry.scope.userId,entry.scope.projectId])!==now.scope)return;
    try{const target=captureBlockingReadbackTarget(entry,value);setError('');if(originalVersion)void reader.readAdoptedVersion(target);else void reader.read(target.sceneId,target.nativeProjectId,target);}catch(problem){setError(message(problem));}
  }
  function readFromDraft(){const now=binding.current,original=draftRef.current;if(!original||!alive.current||!now.active||now.blocked||!now.client||operation.current||submission.isBusy()||original.scope!==now.scope)return;setError('');void reader.read(original.context.source.scene.id,original.context.source.projectId);}
  useEffect(()=>{alive.current=true;const leave=(event:BeforeUnloadEvent)=>{if(draftRef.current||submission.isOccupied()){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>{alive.current=false;operation.current?.controller.abort();window.removeEventListener('beforeunload',leave);};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setError('');setNotice('');},[epoch]);
  useEffect(()=>{if(!active||blocked){operation.current?.controller.abort();operation.current=null;setBusy(false);}},[active,blocked]);
  async function offer(input:BlockingSourceOffer){
    const now=binding.current;if(!alive.current||!now.active||now.blocked||!now.client||!now.scope||operation.current||draftRef.current||submission.isOccupied())return;
    const ticket={epoch:now.epoch,controller:new AbortController(),client:now.client,scope:now.scope,projectId};operation.current=ticket;setBusy(true);setError('');
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.client===ticket.client&&binding.current.active&&!binding.current.blocked&&!ticket.controller.signal.aborted&&!draftRef.current&&!submission.isOccupied();
    try{
      const head=WorkbenchStateSchema.parse(snapshotJson(input.head,32768,128)),scene=Pin.parse(snapshotJson(input.scene,4096)),root=Pin.parse(snapshotJson(input.root,4096));if(head.projectKey!==ticket.projectId||head.schemaVersion!=='0.9.0-draft')throw new ApiError('INVALID_REQUEST');
      const actual=await ticket.client.getWorkbenchState(ticket.projectId,ticket.controller.signal);if(!current())return;if(!sameAnchorHead(head,actual))throw new ApiError('CONFLICT');
      async function readScenePlan<T extends {id:string;version:number;basedOn:{scene:{id:string}}}>(collection:'director_plans'|'blocking_plans',parse:(value:unknown)=>T):Promise<T|null>{
        const response=await ticket.client.readWorkbenchSnapshot(ticket.projectId,{collection,sceneId:scene.id,expectedRevision:head.snapshotRevision,limit:2},ticket.controller.signal);if(!current())return null;
        if(response.projectId!==head.projectId||response.writeVersion!==head.writeVersion||response.schemaVersion!==head.schemaVersion||response.nextCursor!==null||response.rows.length>1||response.counts.length>1||response.counts.some(row=>row.collection!==collection)||(response.counts.find(row=>row.collection===collection)?.count??0)!==response.rows.length||response.rows.some(row=>row.ref.collection!==collection||row.role!=='owned'))throw new ApiError('BAD_RESPONSE');
        const row=response.rows[0];if(!row)return null;const plan=parse(row.value);if(plan.id!==row.ref.id||plan.version!==row.ref.version||plan.basedOn.scene.id!==scene.id)throw new ApiError('BAD_RESPONSE');return plan;
      }
      const director=await readScenePlan('director_plans',value=>DirectorPlanSchema.parse(value));if(!current())return;if(!director)throw new ApiError('NOT_FOUND');
      const context=await ticket.client.readBlockingContext(ticket.projectId,{expectedProjectId:head.projectId,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,scene,director:{id:director.id,version:director.version},sceneRoot:root},ticket.controller.signal);if(!current())return;
      const originalPlan=await readScenePlan('blocking_plans',value=>BlockingPlanSchema.parse(value));if(!current())return;
      const value={id:originalPlan?.id??newAnchorId(),scope:ticket.scope,actorId:head.actorId,canWrite:head.canWrite,originalPlan,context};draftRef.current=value;setDraft(value);setNotice(originalPlan?'已读取正式布局，原机位身份与坐标保留；明确处理来源变化后可准备修订。':'已读取完整来源；当前仍是本地布局草稿。');onOpen();
    }catch(problem){if(current())setError(message(problem));}finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  function freezeNative(plan:BlockingPlan){
    const original=draftRef.current,now=binding.current;if(!original||!identity||!now.active||now.blocked||operation.current||submission.isOccupied()||original.scope!==now.scope||!original.canWrite||!original.actorId)return;
    try{if(JSON.stringify([identity.tenantId,identity.userId,projectId])!==original.scope||plan.id!==original.id||plan.basedOn.contextDigest!==original.context.digest)throw new ApiError('INVALID_REQUEST');const source=original.context.source,edit=original.originalPlan?{kind:'revise' as const,id:original.id,expectedVersion:original.originalPlan.version,layout:plan.layout}:{kind:'create' as const,id:original.id,layout:plan.layout};submission.offer(captureBlockingNativePending({schema:'camery.blocking-native-pending/local-v1',scope:{tenantId:identity.tenantId,userId:identity.userId,projectId},actorId:original.actorId,context:original.context,originalPlan:original.originalPlan,command:{applicationId:'blocking-'+newAnchorId(),expectedProjectId:source.projectId,expectedSnapshotRevision:source.snapshotRevision,expectedWriteVersion:source.writeVersion,scene:source.scene,director:source.director,sceneRoot:source.sceneRoot,contextDigest:original.context.digest,edit}}));setError('');setNotice('已固定完整正式原命令；发送情况与实际回执见下方候选区。');}catch(problem){setError(message(problem));}
  }
  function exportDraft(input:Parameters<Parameters<typeof BlockingPlanEditor>[0]['onExport']>[0]){
    const original=draftRef.current,now=binding.current;if(!original||!now.active||original.scope!==now.scope)return;
    try{const [tenantId,userId,businessProjectId]=JSON.parse(original.scope) as string[],base={scope:{tenantId:tenantId!,userId:userId!,projectId:businessProjectId!},id:original.id,actorId:original.actorId,canWrite:original.canWrite,originalPlan:original.originalPlan,context:original.context};exportBlockingLocalDraft('inspector' in input?{...base,schema:'camery.blocking-draft/local-v3',editor:input}:{...base,schema:'camery.blocking-draft/local-v2',editor:input});setError('');setNotice('已导出完整来源、布局、未完成输入和原正式对象。');}catch(problem){setError(message(problem));}
  }
  async function openDraft(file:File){
    const now=binding.current;if(!alive.current||!now.active||now.blocked||!now.client||!now.scope||operation.current||draftRef.current||submission.isOccupied())return;
    const ticket={epoch:now.epoch,controller:new AbortController(),client:now.client,scope:now.scope,projectId};operation.current=ticket;setBusy(true);setError('');
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.client===ticket.client&&binding.current.active&&!binding.current.blocked&&!ticket.controller.signal.aborted&&!draftRef.current&&!submission.isOccupied();
    try{if(file.size>BLOCKING_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');const saved=await readBlockingDraft(new Uint8Array(await file.arrayBuffer()));if(!current())return;const importedScope=JSON.stringify([saved.scope.tenantId,saved.scope.userId,saved.scope.projectId]);if(importedScope!==ticket.scope)throw new ApiError('INVALID_REQUEST');const value:Draft={id:saved.id,scope:importedScope,actorId:saved.actorId,canWrite:saved.canWrite,originalPlan:saved.originalPlan,context:saved.context,restored:saved.editor};draftRef.current=value;setDraft(value);setNotice('已恢复完整原布局、机位身份和未完成输入。来源保持原版本，尚未准备或采用候选。');onOpen();}catch(problem){if(current())setError(message(problem));}finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  const bound=!!draft&&draft.scope===scope,editable=active&&!blocked&&!busy&&bound&&!submission.occupied;
  const pane=<section className="anchor-native-workspace blocking-workspace" style={{display:active?'block':'none'}} aria-label="站位与机位编辑"><header><span>DIRECTOR → BLOCKING → CAMERA</span><h2>安排这一场的空间与视线</h2><p>在下方原生目录选择具备正式场次／地点／轴线的场景根，再明确打开站位编辑。导演阐述须已采用，来源保持固定。</p></header>{!draft&&<label>恢复完整本地布局稿（v2／v3）<input type="file" accept=".json,application/json" disabled={!active||blocked||busy||submission.occupied||!client||!scope} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void openDraft(file);}}/></label>}{draft&&!bound&&<p role="status">原布局草稿保留，请返回原身份与项目继续编辑。</p>}{draft&&<div style={{display:bound?'block':'none'}}><button type="button" disabled={!active||blocked||busy||reader.busy||!client||submission.isBusy()} onClick={readFromDraft}>明确读取本场当前正式布局，保留此稿</button><BlockingPlanEditor key={`${draft.id}:${draft.context.digest}`} id={draft.id} context={draft.context} initialPlan={draft.originalPlan} {...(draft.restored?{initialDraft:draft.restored}:{})} visible={active&&bound} editable={editable} canPrepare={draft.canWrite&&draft.actorId!==null} onPrepare={freezeNative} onExport={exportDraft}/></div>}{draft&&<button type="button" disabled={busy||submission.occupied} onClick={()=>{if(operation.current||submission.isOccupied())return;draftRef.current=null;setDraft(null);setError('');}}>明确放弃本地布局</button>}{submission.pane}{reader.pane}{!draft&&<p>尚未选择实际场次来源，没有填入示例站位或机位。</p>}{busy&&<p role="status">正在读取已采用的导演阐述与场景视图…</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}{notice&&<p role="status">{notice}</p>}<p>布局编辑、候选准备和正式采用分别操作。固定后的正式原请求可完整导出／恢复；未固定草稿可完整导出／导入，导入保留原来源和未完成输入。</p></section>;
  return {offer,pane,occupied:!!draft||busy||submission.occupied};
}
