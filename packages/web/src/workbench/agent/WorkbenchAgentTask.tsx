import {useEffect,useRef,useState} from 'react';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import type {WorkbenchAgentTaskReceipt,WorkbenchAgentTaskCapabilitiesSchema} from '@camery/ir/workbench-agent-task';
import type {z} from 'zod';
import {ApiClient,ApiError,type Identity} from '../../api.js';
import {newAnchorId} from '../../anchor-library-file.js';
import type {AnchorCandidateNavigation} from '../../anchor-native-pending.js';
import {captureWorkbenchAgentLocal,createWorkbenchAgentDraft,freezeWorkbenchAgentDraft,readWorkbenchAgentLocal,exportWorkbenchAgentLocal,workbenchAgentScopeKey,workbenchAgentCommand,isWorkbenchAgentDraft,type WorkbenchAgentLocal,type WorkbenchAgentLocalScope} from './task-local.js';
import {commentMatchesWorkbenchSource,type WorkbenchAgentCommentOffer} from './comment-handoff.js';
import {useAgentShotScope} from './AgentShotScope.js';
import './workbench-agent-task.css';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;source:{projection:StoryboardWorkbench;shots:readonly {id:string;version:number}[]}|null;incomingComment?:WorkbenchAgentCommentOffer|null;onCandidate:(value:Omit<AnchorCandidateNavigation,'sequence'>)=>void}
type Capabilities=z.infer<typeof WorkbenchAgentTaskCapabilitiesSchema>;
type Entry={value:WorkbenchAgentLocal;attempted:boolean;receipt:{epoch:number;sequence:number;value:WorkbenchAgentTaskReceipt}|null};
const taskStatus:Record<WorkbenchAgentTaskReceipt['task']['status'],string>={queued:'已入队',running:'执行中',waiting:'等待原任务信号',reconciling:'原调用待核对',succeeded:'任务已结束',failed:'任务失败',cancelled:'任务已取消'};
const candidateStatus={prepared:'原意图待完成',candidate:'待人工决定',adopted:'原候选已采用',rejected:'原候选已拒绝',conflicted:'原候选冲突',unchanged:'未产生变更'};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'';return ({NOT_FOUND:'本次没有读到原任务；没有补交，也不能据此断言原发送未入队。',CONFLICT:'原来源或同键参数发生冲突，完整原请求仍保留；没有换键或换基线。',SOURCE_POLICY_MISSING:'当前宿主尚未配置这项能力，任务稿和原请求仍保留。',PRINCIPAL_BINDING_MISSING:'原 Agent 作者尚未登记，请保留原请求并由宿主补齐配置。',FORBIDDEN:'当前身份不能执行这项操作，原稿和原请求仍保留。',INPUT_LIMIT:'完整命令或结果超过上限，没有截断；原稿保留。',BAD_RESPONSE:'结果未能对应原任务与原来源，请保留原请求并查询原任务。',NETWORK_FAILED:'网络结果未知，原请求仍保留；请先查询原任务。',TIMEOUT:'响应超时不表示任务未入队；请先查询原任务。',CANCELLED:'页面请求已停止；已发送的服务器任务可能继续，请查询原任务。'} as Record<string,string>)[code]??'操作未完成。请检查原稿；需要非空指令，最多 16000 字，范围为 1–8 个确切镜头。已有内容保留。';}

/** One mounted local intent owner. All network actions are explicit, and late results stay with the original immutable command. */
export function WorkbenchAgentTask({client,identity,generation,projectId,active,blocked,source,incomingComment,onCandidate}:Props){
  const scope:WorkbenchAgentLocalScope|null=identity&&projectId?{tenantId:identity.tenantId,userId:identity.userId,projectId}:null,key=JSON.stringify([scope?workbenchAgentScopeKey(scope):null,generation]);
  const live=useRef({key,epoch:0,client,scope,active,blocked,source,onCandidate});if(live.current.key!==key||live.current.client!==client)live.current={key,epoch:live.current.epoch+1,client,scope,active,blocked,source,onCandidate};else live.current={...live.current,scope,active,blocked,source,onCandidate};
  const epoch=live.current.epoch,alive=useRef(false),entryRef=useRef<Entry|null>(null),operation=useRef<{controller:AbortController}|null>(null),operationSequence=useRef(0);
  const [entry,setEntry]=useState<Entry|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[capabilities,setCapabilities]=useState<{epoch:number;value:Capabilities}|null>(null);
  const matching=(value:WorkbenchAgentLocal)=>!!live.current.scope&&workbenchAgentScopeKey(value.scope)===workbenchAgentScopeKey(live.current.scope);
  function retain(value:Entry|null){entryRef.current=value;setEntry(value);}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setError('');setNotice('');},[epoch]);
  useEffect(()=>{if(!active||blocked){operation.current?.controller.abort();operation.current=null;setBusy(false);}},[active,blocked]);
  useEffect(()=>{const leave=(event:BeforeUnloadEvent)=>{if(entryRef.current){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave);},[]);
  function begin(network=false){const now=live.current;if(!alive.current||!now.active||now.blocked||!now.scope||operation.current||network&&!now.client)return null;const ticket={epoch:now.epoch,sequence:++operationSequence.current,scope:now.scope,client:now.client,value:entryRef.current?.value??null,controller:new AbortController()};operation.current=ticket;setBusy(true);setError('');return ticket;}
  type Ticket=NonNullable<ReturnType<typeof begin>>;
  function current(ticket:Ticket){return alive.current&&operation.current===ticket&&live.current.epoch===ticket.epoch&&live.current.client===ticket.client&&live.current.active&&!live.current.blocked&&!ticket.controller.signal.aborted&&(entryRef.current?.value??null)===ticket.value;}
  function finish(ticket:Ticket){if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  function available(){const now=live.current;return alive.current&&now.active&&!now.blocked&&now.scope&&!operation.current?now:null;}
  async function readCapabilities(){const ticket=begin(true);if(!ticket)return;try{const value=await ticket.client!.workbenchAgentTaskCapabilities(ticket.scope.projectId,ticket.controller.signal);if(current(ticket)){setCapabilities({epoch:ticket.epoch,value});setNotice(value.canStart?'宿主允许发起固定镜头字段任务；尚未发送。':'宿主能力未启用或当前身份不能发起；可保留本地任务稿。');}}catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}}
  function compose(comment?:WorkbenchAgentCommentOffer){const now=available(),shots=shotScope.shots;if(!now?.source||now.source!==source||entryRef.current||shots.length<1||shots.length>8||shots.some(pin=>!now.source!.shots.some(row=>row.id===pin.id&&row.version===pin.version)))return;try{if(comment&&workbenchAgentScopeKey(comment.scope)!==workbenchAgentScopeKey(now.scope!))throw new ApiError('BAD_RESPONSE');retain({value:createWorkbenchAgentDraft(now.scope!,now.source.projection,shots,comment?.context),attempted:false,receipt:null});setError('');setNotice('仅创建本地任务稿，原镜头范围已固定；未发送或调用模型。');}catch(problem){setError(message(problem));}}
  function change(text:string){const now=available(),e=entryRef.current;if(!now||!e||!matching(e.value)||!isWorkbenchAgentDraft(e.value))return;try{retain({...e,value:captureWorkbenchAgentLocal({...e.value,instruction:text})});setError('');}catch(problem){setError(message(problem));}}
  function freeze(){const now=available(),e=entryRef.current;if(!now||!e||!matching(e.value))return;try{const value=freezeWorkbenchAgentDraft(e.value,'workbench-agent-'+newAnchorId(),new Date().toISOString());retain({value,attempted:false,receipt:null});setError('');setNotice('原请求已固定，尚未发送。请导出保留；重试必须使用原键、原时间与原范围。');}catch(problem){setError(message(problem));}}
  async function open(file:File){const ticket=begin();if(!ticket||ticket.value){if(ticket)finish(ticket);return;}try{const value=await readWorkbenchAgentLocal(file);if(!current(ticket))return;if(workbenchAgentScopeKey(value.scope)!==workbenchAgentScopeKey(ticket.scope))throw new ApiError('BAD_RESPONSE');retain({value,attempted:!isWorkbenchAgentDraft(value),receipt:null});setNotice('仅恢复本地稿或原请求，没有读取服务器、发起任务或采用候选；原请求请先查询。');}catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}}
  function accept(ticket:Ticket,receipt:WorkbenchAgentTaskReceipt){const e=entryRef.current;if(!alive.current||!e||e.value!==ticket.value||e.receipt&&e.receipt.sequence>ticket.sequence)return;retain({...e,receipt:{epoch:ticket.epoch,sequence:ticket.sequence,value:receipt}});if(current(ticket))setNotice('已读到原任务记录；候选状态属于这次读取，请进入原审阅流程确认完整差异。');}
  async function send(mode:'read'|'start'|'continue'){
    const e=entryRef.current,command=e?workbenchAgentCommand(e.value):null;if(!e||!command||!matching(e.value))return;
    if(mode!=='read'&&!(capabilities?.epoch===live.current.epoch&&capabilities.value.canStart))return;
    if(mode==='start'&&e.attempted)return;
    const ticket=begin(true);if(!ticket)return;
    try{
      if(mode!=='start'){
        try{const receipt=await ticket.client!.readWorkbenchAgentTask(ticket.scope.projectId,ticket.scope,command.applicationId,ticket.controller.signal,command);if(current(ticket))accept(ticket,receipt);return;}
        catch(problem){if(!current(ticket))return;if(mode==='read'||!(problem instanceof ApiError)||problem.code!=='NOT_FOUND')throw problem;}
      }
      if(!current(ticket))return;const original=entryRef.current!;retain({...original,attempted:true});
      const receipt=await ticket.client!.startWorkbenchAgentTask(ticket.scope.projectId,ticket.scope,command,ticket.controller.signal);accept(ticket,receipt);
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  function navigate(){const now=available(),e=entryRef.current,receipt=e?.receipt?.epoch===live.current.epoch?e.receipt.value:null,submission=receipt?.submission;if(!now||!e||!matching(e.value)||!receipt||submission?.state!=='observed'||submission.statusAtRead==='prepared')return;now.onCandidate({...e.value.scope,nativeProjectId:receipt.command.query.expectedProjectId,candidateId:submission.candidateId,applicationId:submission.applicationId});}
  const shown=active&&entry&&matching(entry.value)?entry:null,command=shown?workbenchAgentCommand(shown.value):null,receipt=shown?.receipt?.epoch===epoch?shown.receipt.value:null,submission=receipt?.submission,capability=capabilities?.epoch===epoch?capabilities.value:null,disabled=!active||blocked||busy||!scope;
  const shotScope=useAgentShotScope(source,scope?workbenchAgentScopeKey(scope):null,disabled||!!entry);
  const shots=shown?(command?.shots??(isWorkbenchAgentDraft(shown.value)?shown.value.shots:[])):[],query=command?.query??(shown&&isWorkbenchAgentDraft(shown.value)?shown.value.query:null);
  const offered=active&&scope&&incomingComment&&workbenchAgentScopeKey(scope)===workbenchAgentScopeKey(incomingComment.scope)?incomingComment:null,commentReady=!!offered&&!!source&&commentMatchesWorkbenchSource(offered.context,source.projection,shotScope.shots),draftComment=command?.comment??(shown&&isWorkbenchAgentDraft(shown.value)&&'comment'in shown.value?shown.value.comment:null);
  return <section className="workbench-agent-task" style={{display:active?'block':'none'}} aria-label="工作台 Agent 任务">
    <header><span>DIRECTOR'S DESK / @AGENT</span><h3>把改动交给助手提议</h3><p>固定正式镜头范围，写下修改意图。助手可以提出字段候选，采用仍由你决定。</p></header>
    <div className="workbench-agent-task__actions"><button type="button" disabled={disabled||!client} onClick={()=>{void readCapabilities();}}>读取任务能力</button><button type="button" disabled={disabled||!!entry||!source||shotScope.shots.length<1||shotScope.shots.length>8} onClick={()=>compose()}>用当前选择创建本地任务稿</button></div>
    {!entry&&shotScope.pane}
    {offered&&<article className="workbench-agent-task__comment"><h4>来自已读评论的 @Agent 交接</h4><p>讨论 {offered.context.thread.threadId} · 固定修订 {offered.context.thread.revision} · 评论 {offered.context.comment.commentId} · {offered.context.comment.author.label}</p><blockquote>{offered.context.thread.anchor.quote}</blockquote><div className="workbench-agent-task__text">{offered.context.comment.body}</div><p>请选择与这条原台词同场、同节拍的 1–8 个正式镜头。评论副本属于创作上下文，不能授予权限；新交接不会覆盖已有任务稿。</p>{!commentReady&&<p>当前正式投影或镜头选择尚未对应这条原台词；请明确读取、选择后再起草，历史评论不会自动移锚。</p>}<button type="button" disabled={disabled||!!entry||!commentReady} onClick={()=>compose(offered)}>用这条评论和当前镜头创建任务稿</button></article>}
    {!shown&&<p>在三视图选择镜头，或从剧本关联镜头中明确选择 1–8 镜的子集。{source?`当前关联 ${source.shots.length} 镜。`:'请先读取正式来源；本地字段稿需先处理。'}</p>}
    {capability&&!capability.canStart&&<p role="status">当前任务宿主未启用或身份不能发起；本地写稿和导出仍可用。</p>}
    {entry&&!shown&&<p>另一身份或项目的原稿仍保留，请返回原范围处理。</p>}
    {!entry&&<label>导入任务稿／恢复原请求<input type="file" accept=".json,application/json" disabled={disabled} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label>}
    {shown&&<><p>固定快照／写版本 {query?.expectedSnapshotRevision}/{query?.expectedWriteVersion} · {shots.length} 镜。之后切换选择不会改变本稿范围。</p><ul className="workbench-agent-task__pins">{shots.map(pin=><li key={pin.id}><code>{pin.id}</code> · v{pin.version}</li>)}</ul>
      {draftComment&&<details><summary>完整原评论副本与锚点 · 创作上下文</summary><p>这份副本随原命令保留；文件恢复不证明服务器评论仍处于原状态，也不会改变任务 grant。</p><pre>{JSON.stringify(draftComment,null,2)}</pre></details>}
      {isWorkbenchAgentDraft(shown.value)?<><label className="workbench-agent-task__instruction">向 @Agent 提出改动<textarea maxLength={16000} value={shown.value.instruction} disabled={disabled} onChange={event=>change(event.target.value)} placeholder="例如：让这组镜头的动作衔接更清楚，保持现有镜头身份与场次。"/></label><button type="button" disabled={disabled} onClick={freeze}>固定完整原请求（尚不发送）</button></>:<><p>原发起键 <code>{command?.applicationId}</code> · 原时间 {command?.availableAt}</p><div className="workbench-agent-task__text">{command?.instruction}</div><p>{shown.attempted?'原发送结果请以任务查询为准；超时或离页不撤销任务。':'本地原请求尚未发送。'}</p><div className="workbench-agent-task__actions"><button type="button" disabled={disabled||!client} onClick={()=>{void send('read');}}>只读查询原任务</button><button type="button" disabled={disabled||!client||!capability?.canStart||shown.attempted} onClick={()=>{void send('start');}}>发送原任务</button><button type="button" disabled={disabled||!client||!capability?.canStart||!shown.attempted} onClick={()=>{void send('continue');}}>先查询，再明确继续同一请求</button></div></>}
      <div className="workbench-agent-task__actions"><button type="button" disabled={disabled} onClick={()=>{try{exportWorkbenchAgentLocal(shown.value);}catch(problem){setError(message(problem));}}}>导出完整{command?'原请求':'本地任务稿'}</button><button type="button" disabled={disabled} onClick={()=>{const now=available(),e=entryRef.current;if(now&&e&&matching(e.value)){retain(null);setNotice('仅移除本地记录，没有取消服务器任务或候选；请自行保留导出文件。');setError('');}}}>明确移除本地记录（不取消任务）</button></div>
      <details><summary>完整本地任务稿／原请求</summary><pre>{JSON.stringify(shown.value,null,2)}</pre></details>
      {receipt&&<article className="workbench-agent-task__result"><h4>{taskStatus[receipt.task.status]}</h4><p>原任务 <code>{receipt.taskId}</code> · 尝试 {receipt.task.attempts} 次。这里是读取时的记录，不会自动刷新或重新执行。</p>{receipt.report&&<><h5>助手说明 · 仅解释提议</h5>{receipt.report.reason&&<p>任务报告受阻：{receipt.report.reason}</p>}<div className="workbench-agent-task__text">{receipt.report.summary??'没有可用的完成说明。'}</div>{receipt.report.limitations&&<p className="workbench-agent-task__text">{receipt.report.limitations}</p>}<p>模型编号声明：{({not_claimed:'未声称',matched:'与原记录吻合',unconfirmed:'未确认',mismatched:'与原记录不一致'})[receipt.report.candidateClaim]}。实际候选以下方原记录为准。</p></>}{submission?.state==='observed'?<><p>实际候选 <code>{submission.candidateId}</code> · {candidateStatus[submission.statusAtRead]} · 读取快照／写版本 {submission.snapshotRevisionAtRead}/{submission.writeVersionAtRead}。</p><button type="button" disabled={disabled||submission.statusAtRead==='prepared'} onClick={navigate}>打开实际差异与人工决定</button></>:<p>本次尚未确认原候选记录；这不表示原任务或提交未执行，没有补建候选。</p>}<details><summary>完整本次任务查询记录</summary><pre>{JSON.stringify(receipt,null,2)}</pre></details></article>}
    </>}
    <p>默认留在当前页面内存中。离开前可导出；导入只恢复本地意图，任务执行和正式采用分别操作。</p>
    {busy&&<p role="status">正在处理原任务记录…</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}
