import {useEffect,useId,useRef,useState} from 'react';
import {DialogueLine,type DialogueLine as NativeLine} from '@camery/ir';
import type {WorkbenchSnapshot} from '@camery/ir/workbench';
import {CreateLineCommentSchema,ReplyLineCommentSchema,ResolveLineCommentSchema,type LineCommentReceipt} from '@camery/ir/line-comments';
import type {LineCommentMessagesPage} from '@camery/ir/line-comments-http';
import {ApiClient,ApiError} from './api.js';
import {exportLineCommentPending as exportPending,type LineCommentPendingEntry as PendingEntry} from './line-comment-pending.js';
import {captureLineCommentNavigationReference,type LineCommentNavigation} from './line-comment-navigation.js';
import {LineCommentHistoryPane} from './LineCommentHistoryPane.js';
import {LineCommentExportPane} from './LineCommentExportPane.js';
import {LineCommentDraftPane} from './LineCommentDraftPane.js';
import {lineCommentCreateTarget,lineCommentThreadTarget,lineCommentDraftMatch,type LineCommentDraftFile,type LineCommentDraftSnapshot} from './line-comment-draft.js';
import './line-comments-styles.css';
import {hasWorkbenchAgentMention} from '@camery/ir/workbench-agent-comment';
import {createWorkbenchAgentCommentOffer,type WorkbenchAgentCommentOfferValue} from './workbench/agent/comment-handoff.js';

interface Props{client:ApiClient;generation:number;projectId:string;active:boolean;expectedTenantId?:string;expectedUserId?:string;incomingSource?:LineCommentNavigation;onAgentComment?:(value:WorkbenchAgentCommentOfferValue)=>void;onFailure:(problem:unknown)=>void;onPendingChange:(entry:PendingEntry|null)=>void}
type Capabilities=Awaited<ReturnType<ApiClient['lineCommentsCapabilities']>>;
type ThreadPage=Awaited<ReturnType<ApiClient['lineCommentThreads']>>;
type Header=Awaited<ReturnType<ApiClient['lineCommentThread']>>['thread'];
type Section='comments'|'events';
type Lane='capabilities'|'lines'|'threads'|'detail'|'comments'|'events';
interface Pending{entry:PendingEntry;phase:'sending'|'uncertain'|'conflict'|'rejected';code:string|null;wasUnknown:boolean}
interface LinePage{snapshot:Pick<WorkbenchSnapshot,'projectId'|'snapshotRevision'|'writeVersion'|'nextCursor'>;lines:NativeLine[];cursors:Array<string|undefined>;index:number;targeted?:boolean}
interface ListPage{page:ThreadPage;cursors:Array<string|undefined>;index:number}
interface Messages{page:LineCommentMessagesPage;cursors:Array<string|undefined>;index:number}
interface Ticket{lane:Lane;epoch:number;controller:AbortController}
const voice={on_screen:'画内对白',inner_monologue:'内心独白',off_screen:'画外对白',narration:'旁白'} as const;
const sourceState={current:'原台词未变',changed:'原台词或归属已变',deleted:'原台词已删除'} as const;
const lanes:Lane[]=['capabilities','lines','threads','detail','comments','events'];
function splitPair(text:string,index:number){if(index<=0||index>=text.length)return false;const before=text.charCodeAt(index-1),after=text.charCodeAt(index);return before>=0xD800&&before<=0xDBFF&&after>=0xDC00&&after<=0xDFFF;}
function offset(value:string):number|null{if(!/^(?:0|[1-9][0-9]*)$/.test(value))return null;const result=Number(value);return Number.isSafeInteger(result)?result:null;}
function validBody(value:string,max:number){return value.trim().length>0&&value.length<=max&&value.isWellFormed()&&!value.includes('\0');}
function errorText(problem:unknown){
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({UNAUTHENTICATED:'会话已不可用，请重新连接工作区。',FORBIDDEN:'当前身份没有此操作所需权限。',CONFLICT:'版本已变化，请重载讨论头或正式台词后再编辑。',SOURCE_CHANGED:'精确台词来源已变化，请重新读取原台词。',THREAD_CONFLICT:'讨论修订已变化，请重读讨论头。',THREAD_RESOLVED:'讨论已解决，请重读讨论头；先重新打开才能回复。',IDEMPOTENCY_CONFLICT:'原操作标识已绑定其他命令，请保留原命令核对，不会自动换键。',UNAVAILABLE:'评论接入或写入能力暂不可用，请刷新能力确认。',SNAPSHOT_STALE:'正式快照已变化，请重新读取原台词。',WRITE_VERSION_CONFLICT:'写版本已变化，请重新读取原台词。',NOT_FOUND:'讨论或正式对象已不存在，请刷新确认。',INVALID_INPUT:'命令未被接受，请检查选区、正文或理由。',INVALID_REQUEST:'命令格式不符合当前评论协议。',INPUT_LIMIT:'内容超过本次接口允许的大小。',BAD_RESPONSE:'服务回执不完整，不能据此确认保存。',NETWORK_FAILED:'连接中断，操作结果可能尚未确认。',TIMEOUT:'响应超时，操作结果尚未确认。',STORAGE_FAILED:'评论记录暂不可用，操作结果尚未确认。',HTTP_FAILED:'服务未返回可靠结果。',PROJECT_BINDING_MISSING:'项目尚未关联正式内容。',SOURCE_POLICY_MISSING:'评论来源能力尚未接入。'} as Record<string,string>)[code]??'暂时无法完成操作，请保留当前内容后重试。';
}

/** Isolate sessions even when a caller changes scope without providing its own React key. */
export function LineCommentsPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenant:props.expectedTenantId,user:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenant!==props.expectedTenantId||scope.current.user!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenant:props.expectedTenantId,user:props.expectedUserId,key:scope.current.key+1};
  return <LineCommentsSession key={scope.current.key} {...props}/>;
}
function LineCommentsSession({client,generation,projectId,active,onFailure,onPendingChange,expectedTenantId,expectedUserId,incomingSource,onAgentComment}:Props){
  const [capabilities,setCapabilities]=useState<Capabilities|null>(null),[linePage,setLinePage]=useState<LinePage|null>(null),[lineId,setLineId]=useState<string|null>(null),[stale,setStale]=useState(false);
  const [threads,setThreads]=useState<ListPage|null>(null),[status,setStatus]=useState<''|'open'|'resolved'>(''),[allThreads,setAllThreads]=useState(false),[selectedThread,setSelectedThread]=useState<string|null>(null),[header,setHeader]=useState<Header|null>(null),[section,setSection]=useState<Section>('comments');
  const [messages,setMessages]=useState<Partial<Record<Section,Messages>>>({}),[body,setBody]=useState(''),[reply,setReply]=useState(''),[reason,setReason]=useState(''),[start,setStart]=useState('0'),[end,setEnd]=useState('');
  const [pending,setPendingState]=useState<Pending|null>(null),[receipt,setReceipt]=useState<LineCommentReceipt|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState<Partial<Record<Lane,boolean>>>({});
  const alive=useRef(true),visible=useRef(active),failure=useRef(onFailure),caps=useRef<Capabilities|null>(null),lines=useRef<LinePage|null>(null),currentHeader=useRef<Header|null>(null),pendingRef=useRef<Pending|null>(null),sending=useRef(false),postEpoch=useRef(0),deferredThread=useRef<string|null>(null);
  const controllers=useRef<Partial<Record<Lane,AbortController>>>({}),epochs=useRef<Record<Lane,number>>({capabilities:0,lines:0,threads:0,detail:0,comments:0,events:0}),allThreadsRef=useRef(false),selectionId=useId();
  visible.current=active;failure.current=onFailure;
  const pendingChange=useRef(onPendingChange);pendingChange.current=onPendingChange;
  const navigation=useRef(incomingSource);navigation.current=incomingSource;
  const targetRead=useRef<object|null>(null),[targeting,setTargeting]=useState(false);
  const draftBinding=useRef({linePage,lineId,header,body,reply,reason,start,end,stale,busy,active});draftBinding.current={linePage,lineId,header,body,reply,reason,start,end,stale,busy,active};
  // The shell retains a credential-free copy even if another request clears the current session.
  const setPending=(value:Pending|null)=>{pendingRef.current=value;pendingChange.current(value?.entry??null);setPendingState(value);};
  const invalidate=(lane:Lane)=>{controllers.current[lane]?.abort();delete controllers.current[lane];epochs.current[lane]++;if(alive.current)setBusy(current=>({...current,[lane]:false}));};
  const begin=(lane:Lane):Ticket|null=>{
    if(!alive.current||!visible.current)return null;invalidate(lane);const controller=new AbortController();controllers.current[lane]=controller;
    const ticket={lane,epoch:epochs.current[lane],controller};setBusy(current=>({...current,[lane]:true}));return ticket;
  };
  const current=(ticket:Ticket)=>alive.current&&visible.current&&epochs.current[ticket.lane]===ticket.epoch&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket))setBusy(value=>({...value,[ticket.lane]:false}));};
  const failed=(problem:unknown)=>{setError(errorText(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))failure.current(problem);};
  const clearDetail=()=>{for(const lane of ['detail','comments','events'] as const)invalidate(lane);currentHeader.current=null;setHeader(null);setMessages({});};
  const loadTargetSource=async()=>{
    const incoming=navigation.current;if(!incoming||!expectedTenantId||!expectedUserId||!caps.current?.enabled||pendingRef.current||sending.current||targetRead.current)return;
    const ticket=begin('lines');if(!ticket)return;const token={};targetRead.current=token;setTargeting(true);setError('');setNotice('');
    const same=()=>current(ticket)&&navigation.current===incoming&&targetRead.current===token&&!pendingRef.current&&!sending.current;
    try{
      const reference=captureLineCommentNavigationReference(incoming.reference);
      if(reference.tenantId!==expectedTenantId||reference.projectKey!==projectId||reference.subjectId!==expectedUserId)throw new ApiError('BAD_RESPONSE');
      const value=await client.lineCommentSource(projectId,reference.source,ticket.controller.signal);if(!same())return;
      invalidate('threads');setThreads(null);setSelectedThread(null);clearDetail();allThreadsRef.current=false;setAllThreads(false);
      const next:LinePage={snapshot:{projectId:value.projectId,snapshotRevision:value.snapshotRevision,writeVersion:value.writeVersion,nextCursor:null},lines:[value.line],cursors:[undefined],index:0,targeted:true};
      lines.current=next;setLinePage(next);setLineId(value.line.id);setStart('0');setEnd('');setBody('');setReply('');setReason('');setStale(false);
      setNotice('已按原生版本定点读取完整原台词。当前评论对象已切换，请重新选择范围并填写讨论；没有创建评论。');
      targetRead.current=null;setTargeting(false);void loadThreads(value.line.id,status);
    }catch(problem){if(same()){setError(`未切换评论对象。${errorText(problem)}`);if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))failure.current(problem);}}
    finally{if(targetRead.current===token){targetRead.current=null;if(alive.current)setTargeting(false);}finish(ticket);}
  };
  const loadLines=async(cursor?:string,cursors:Array<string|undefined>=[undefined],index=0):Promise<void>=>{
    if(!caps.current?.enabled||targetRead.current)return;const ticket=begin('lines');if(!ticket)return;setError('');
    // A requested source-page change closes dependent reading before any new draft can target the old page.
    if(!allThreadsRef.current){invalidate('threads');setThreads(null);setSelectedThread(null);clearDetail();}
    try{
      const baseline=cursor?lines.current?.snapshot:undefined;
      const snapshot=await client.readWorkbenchSnapshot(projectId,{collection:'lines',limit:20,...(cursor?{cursor}:{}),...(baseline?{expectedRevision:baseline.snapshotRevision}:{})},ticket.controller.signal);
      if(!current(ticket))return;
      if(baseline&&(snapshot.snapshotRevision!==baseline.snapshotRevision||snapshot.writeVersion!==baseline.writeVersion))throw new ApiError('CONFLICT');
      const rows:NativeLine[]=[];
      for(const row of snapshot.rows){if(row.role!=='owned'||row.ref.collection!=='lines')continue;const parsed=DialogueLine.safeParse(row.value);if(!parsed.success||parsed.data.id!==row.ref.id||parsed.data.version!==row.ref.version)throw new ApiError('BAD_RESPONSE');rows.push(parsed.data);}
      if(rows.length>20)throw new ApiError('BAD_RESPONSE');
      const next={snapshot,lines:rows,cursors,index};lines.current=next;setLinePage(next);setLineId(null);setStart('0');setEnd('');setStale(false);
      if(!allThreadsRef.current){setThreads(null);setSelectedThread(null);clearDetail();}
    }catch(problem){if(current(ticket)){if(problem instanceof ApiError&&['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'].includes(problem.code))setStale(true);failed(problem);}}
    finally{finish(ticket);}
  };
  const loadThreads=async(targetLine:string|undefined,filter:typeof status,cursor?:string,cursors:Array<string|undefined>=[undefined],index=0):Promise<void>=>{
    if(!caps.current?.enabled||targetRead.current)return;const ticket=begin('threads');if(!ticket)return;
    try{const page=await client.lineCommentThreads(projectId,{...(targetLine?{lineId:targetLine}:{}),...(filter?{status:filter}:{}),limit:20,...(cursor?{cursor}:{})},ticket.controller.signal);if(current(ticket))setThreads({page,cursors,index});}
    catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const loadMessages=async(target:Header,targetSection:Section,cursor?:string,cursors:Array<string|undefined>=[undefined],index=0):Promise<void>=>{
    if(!caps.current?.enabled||targetRead.current)return;const ticket=begin(targetSection);if(!ticket)return;
    try{
      const page=await client.lineCommentMessages(projectId,target.threadId,{section:targetSection,expectedThreadRevision:target.revision,limit:20,...(cursor?{cursor}:{})},ticket.controller.signal);
      if(!current(ticket))return;
      if(page.total!==(targetSection==='comments'?target.commentCount:target.eventCount))throw new ApiError('BAD_RESPONSE');
      setMessages(value=>({...value,[targetSection]:{page,cursors,index}}));
    }catch(problem){if(current(ticket)){
      if(problem instanceof ApiError&&['CONFLICT','THREAD_CONFLICT','THREAD_RESOLVED'].includes(problem.code)){clearDetail();setNotice('讨论在分页期间已变化。旧消息页已清空，正在只重载讨论头；请按新修订重新读取。');void loadThread(target.threadId,false);}
      else failed(problem);
    }}finally{finish(ticket);}
  };
  const loadThread=async(threadId:string,withMessages=true):Promise<void>=>{
    if(!caps.current?.enabled||targetRead.current)return;clearDetail();setSelectedThread(threadId);const ticket=begin('detail');if(!ticket)return;
    try{
      const detail=await client.lineCommentThread(projectId,threadId,ticket.controller.signal);if(!current(ticket))return;
      currentHeader.current=detail.thread;setHeader(detail.thread);
      if(withMessages)void loadMessages(detail.thread,section);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const loadCapabilities=async(refresh=false):Promise<void>=>{
    const ticket=begin('capabilities');if(!ticket)return;setError('');
    try{
      const value=await client.lineCommentsCapabilities(projectId,ticket.controller.signal);if(!current(ticket))return;caps.current=value;setCapabilities(value);
      if(!value.enabled){for(const lane of lanes)if(lane!=='capabilities')invalidate(lane);return;}
      if(refresh||!lines.current)void loadLines();
      if(refresh&&allThreadsRef.current)void loadThreads(undefined,status);
      const deferred=deferredThread.current;if(deferred){deferredThread.current=null;void loadThread(deferred);}
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;postEpoch.current++;for(const lane of lanes){controllers.current[lane]?.abort();epochs.current[lane]++;}};},[]);
  useEffect(()=>{
    if(active)void loadCapabilities();else{targetRead.current=null;setTargeting(false);for(const lane of lanes)invalidate(lane);}
  },[active]);
  useEffect(()=>{if(targetRead.current){targetRead.current=null;setTargeting(false);invalidate('lines');}},[incomingSource]);
  const selected=linePage?.lines.find(line=>line.id===lineId)??null,a=offset(start),b=offset(end);
  const validRange=!!selected&&a!==null&&b!==null&&a<b&&b<=selected.text.length&&b-a<=2000&&!splitPair(selected.text,a)&&!splitPair(selected.text,b);
  const quote=validRange&&selected&&a!==null&&b!==null?selected.text.slice(a,b):'';
  const canWrite=capabilities?.enabled===true&&capabilities.canWrite,locked=!!pending||targeting;
  const createDraftTarget=selected&&linePage?lineCommentCreateTarget(linePage.snapshot,selected):null,threadDraftTarget=header?lineCommentThreadTarget(header):null;
  const restoreDraft=(file:LineCommentDraftFile,baseline:LineCommentDraftSnapshot,binding:object,sourceEpoch:number):boolean=>{
    const actual=draftBinding.current;
    if(!alive.current||!visible.current||!actual.active||!expectedTenantId||!expectedUserId||!caps.current?.enabled||!caps.current.canWrite||pendingRef.current||sending.current||targetRead.current||Object.values(actual.busy).some(Boolean))return false;
    const owner={tenantId:expectedTenantId,projectKey:projectId,subjectId:expectedUserId};
    if(file.snapshot.kind==='create'&&baseline.kind==='create'){
      const page=actual.linePage,line=page?.lines.find(row=>row.id===actual.lineId);
      if(actual.stale||!page||!line||page!==binding||lines.current!==page||epochs.current.lines!==sourceEpoch||actual.body!==baseline.body||actual.start!==baseline.start||actual.end!==baseline.end)return false;
      const target=lineCommentCreateTarget(page.snapshot,line);if(!target||lineCommentDraftMatch(file,owner,target)!=='same_target')return false;
      setBody(file.snapshot.body);setStart(file.snapshot.start);setEnd(file.snapshot.end);
    }else if(file.snapshot.kind==='thread'&&baseline.kind==='thread'){
      if(!actual.header||actual.header!==binding||currentHeader.current!==actual.header||epochs.current.detail!==sourceEpoch||actual.reply!==baseline.reply||actual.reason!==baseline.reason)return false;
      const target=lineCommentThreadTarget(actual.header);if(!target||lineCommentDraftMatch(file,owner,target)!=='same_target')return false;
      setReply(file.snapshot.reply);setReason(file.snapshot.reason);
    }else return false;
    setError('');setNotice('已恢复原目标的本地未提交输入；未创建操作标识或发送命令，请按原选区、正文和版本条件明确提交。');return true;
  };
  const chooseLine=(line:NativeLine)=>{
    if(pendingRef.current||busy.lines||targetRead.current)return;invalidate('lines');allThreadsRef.current=false;setAllThreads(false);invalidate('threads');clearDetail();setSelectedThread(null);setLineId(line.id);setStart('0');setEnd('');setBody('');setReply('');setReason('');setThreads(null);setError('');void loadThreads(line.id,status);
  };
  const perform=async(entry:PendingEntry,retry=false)=>{
    if(!visible.current||!alive.current||!caps.current?.enabled||!caps.current.canWrite||sending.current||targetRead.current||(!retry&&pendingRef.current))return;
    const wasUnknown=pendingRef.current?.wasUnknown??false;for(const lane of lanes)invalidate(lane);
    sending.current=true;const operation=++postEpoch.current;setPending({entry,phase:'sending',code:null,wasUnknown});setError('');setNotice('');
    try{
      const value=entry.kind==='create'?await client.createLineComment(projectId,entry.command):entry.kind==='reply'?await client.replyLineComment(projectId,entry.command):await client.setLineCommentStatus(projectId,entry.command);
      if(!alive.current||operation!==postEpoch.current)return;
      setReceipt(value);setPending(null);setNotice(`已取得原操作回执${value.replayed?'（幂等重放）':''}。动作修订为 ${value.threadRevision}；正在另读讨论当前头。`);
      if(entry.kind==='create')setBody('');else if(entry.kind==='reply')setReply('');else setReason('');
      setSelectedThread(value.threadId);clearDetail();
      if(visible.current){if(allThreadsRef.current||lineId)void loadThreads(allThreadsRef.current?undefined:lineId??undefined,status);void loadThread(value.threadId);}else deferredThread.current=value.threadId;
    }catch(problem){if(!alive.current||operation!==postEpoch.current)return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN',conflict=['CONFLICT','SOURCE_CHANGED','THREAD_CONFLICT','THREAD_RESOLVED','IDEMPOTENCY_CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'].includes(code);
      const rejected=['INVALID_INPUT','INVALID_REQUEST','NOT_FOUND','INPUT_LIMIT','UNSUPPORTED_FORMAT','MALFORMED_DOCUMENT','SOURCE_POLICY_MISSING'].includes(code)||(!wasUnknown&&['UNAUTHENTICATED','FORBIDDEN'].includes(code));
      setPending({entry,phase:wasUnknown?'uncertain':conflict?'conflict':rejected?'rejected':'uncertain',code,wasUnknown:wasUnknown||(!conflict&&!rejected)});failed(problem);
      if(conflict){
        if(entry.kind==='create')setStale(true);
        else{clearDetail();if(visible.current)void loadThread(entry.command.threadId,false);else deferredThread.current=entry.command.threadId;}
      }
    }finally{if(alive.current&&operation===postEpoch.current)sending.current=false;}
  };
  const create=()=>{
    if(!selected||!linePage||busy.lines||!validRange||a===null||b===null||!validBody(body,4000)||stale||pendingRef.current)return;
    try{const parsed=CreateLineCommentSchema.safeParse({operationId:crypto.randomUUID(),threadId:crypto.randomUUID(),expectedSnapshotRevision:linePage.snapshot.snapshotRevision,expectedWriteVersion:linePage.snapshot.writeVersion,lineId:selected.id,lineVersion:selected.version,start:a,end:b,quote,body});if(!parsed.success)throw new ApiError('INVALID_REQUEST');void perform({kind:'create',command:Object.freeze(parsed.data)});}catch(problem){failed(problem);}
  };
  const respond=()=>{
    if(!header||header.status!=='open'||!validBody(reply,4000)||pendingRef.current)return;
    try{const parsed=ReplyLineCommentSchema.safeParse({operationId:crypto.randomUUID(),threadId:header.threadId,expectedThreadRevision:header.revision,body:reply});if(!parsed.success)throw new ApiError('INVALID_REQUEST');void perform({kind:'reply',command:Object.freeze(parsed.data)});}catch(problem){failed(problem);}
  };
  const changeStatus=()=>{
    if(!header||!validBody(reason,500)||pendingRef.current)return;
    try{const parsed=ResolveLineCommentSchema.safeParse({operationId:crypto.randomUUID(),threadId:header.threadId,expectedThreadRevision:header.revision,status:header.status==='open'?'resolved':'open',reason});if(!parsed.success)throw new ApiError('INVALID_REQUEST');void perform({kind:'status',command:Object.freeze(parsed.data)});}catch(problem){failed(problem);}
  };
  const discard=()=>{
    const value=pendingRef.current;if(!value||!['conflict','rejected'].includes(value.phase))return;
    setPending(null);setError('');setNotice('已手动放弃该待处理命令。请刷新后检查原稿或讨论，再主动提交新操作。');
    if(value.entry.kind==='create')void loadLines();else void loadThread(value.entry.command.threadId,false);
  };
  const shown=messages[section],reading=Object.values(busy).some(Boolean);
  function handoffComment(commentId:string){
    if(!visible.current||!onAgentComment||!expectedTenantId||!expectedUserId||locked||reading||!header||header!==currentHeader.current||header.sourceState!=='current'||!messages.comments)return;
    try{const value=createWorkbenchAgentCommentOffer({tenantId:expectedTenantId,userId:expectedUserId,projectId},header,messages.comments.page,commentId);onAgentComment(value);setNotice('已交给分镜任务稿待明确选择相关镜头；没有发送任务或修改评论。');}catch(problem){failed(problem);}
  }
  const threadLine=allThreads?undefined:selected?.id;
  const discussionList=<><div className="line-comments-section-title"><h2>{allThreads?'全部台词讨论':'此台词的讨论'}</h2><label>状态<select value={status} disabled={locked||!active} onChange={event=>{const next=event.target.value as typeof status;setStatus(next);setThreads(null);setSelectedThread(null);clearDetail();void loadThreads(threadLine,next);}}><option value="">全部</option><option value="open">进行中</option><option value="resolved">已解决</option></select></label></div>{allThreads&&<p className="line-comments-small">包含来源已变化或已删除的历史锚点；不会把它们重锚到其他台词。</p>}<div className="line-comments-thread-list">{threads?.page.items.map(thread=><button type="button" key={thread.threadId} aria-pressed={thread.threadId===selectedThread} disabled={locked||!active} onClick={()=>{setReply('');setReason('');void loadThread(thread.threadId);}}><span>{thread.status==='open'?'进行中':'已解决'} · 修订 {thread.revision}</span><strong>{thread.anchor.quote}</strong><small>{thread.commentCount} 条评论 / {thread.eventCount} 条状态事件 · {sourceState[thread.sourceState]}</small></button>)}{!threads?.page.items.length&&<p className="line-comments-small">{busy.threads?'正在读取讨论…':'本页没有匹配讨论。'}</p>}</div>{threads&&<div className="line-comments-pager"><button type="button" disabled={!active||locked||busy.threads||threads.index===0} onClick={()=>{const index=threads.index-1;void loadThreads(threadLine,status,threads.cursors[index],threads.cursors,index);}}>上一页讨论</button><span>第 {threads.index+1} 页</span><button type="button" disabled={!active||locked||busy.threads||!threads.page.nextCursor} onClick={()=>{const cursor=threads.page.nextCursor;if(cursor)void loadThreads(threadLine,status,cursor,[...threads.cursors.slice(0,threads.index+1),cursor],threads.index+1);}}>下一页讨论</button></div>}</>;
  return <section className="line-comments" aria-label="台词讨论"><header className="line-comments-heading"><div><p>CAMERY / LINE DISCUSSION</p><h1>把讨论，留在原台词旁。</h1><span>固定台词版本与选区；评论不改变正文，也不改变锁。</span></div><button type="button" disabled={!active||reading||locked} onClick={()=>{void loadCapabilities(true);}}>刷新台词与能力</button></header>
    {error&&<p className="line-comments-error" role="alert">{error}</p>}{notice&&<p className="line-comments-notice" role="status">{notice}</p>}
    {incomingSource&&incomingSource.reference.tenantId===expectedTenantId&&incomingSource.reference.projectKey===projectId&&incomingSource.reference.subjectId===expectedUserId&&<section className="line-comments-source" aria-label="来自正式台词的评论对象"><h2>讨论这一条正式台词。</h2><p>{incomingSource.reference.source.lineId} · v{incomingSource.reference.source.lineVersion} · 原快照 {incomingSource.reference.source.expectedSnapshotRevision} / 写版本 {incomingSource.reference.source.expectedWriteVersion}。</p><p>明确读取完整原台词后，再选择范围并填写评论。不会自动选句、提交评论或解锁正文。</p>{(body||reply||reason)&&<p>切换评论对象会清空当前未提交的表单，请先保留需要的文字；已冻结命令仍须先处理。</p>}<button type="button" disabled={!active||locked||reading||!capabilities?.enabled} onClick={()=>{void loadTargetSource();}}>{targeting?'正在读取指定台词…':body||reply||reason?'读取目标台词并清空当前未提交表单':'明确读取并定位这条台词'}</button>{targeting&&<button type="button" onClick={()=>{targetRead.current=null;setTargeting(false);invalidate('lines');setNotice('已停止本次定位，原评论对象与未提交表单保持。');}}>停止本次定位</button>}</section>}
    {pending&&<section className="line-comments-pending" aria-label="待确认的原操作"><h2>{pending.phase==='sending'?'正在提交冻结的原操作':pending.phase==='uncertain'?'提交结果尚未确认':'原操作未完成，等待手动处理'}</h2><p>操作 <code>{pending.entry.command.operationId}</code> · 讨论 <code>{pending.entry.command.threadId}</code></p><p>原命令与正文已固定；不会换键重发，也不会从相似文字推测保存成功。{pending.code&&` 返回代码：${pending.code}`}</p><div>{pending.phase==='uncertain'&&<button type="button" disabled={!active||!canWrite} onClick={()=>{void perform(pending.entry,true);}}>重试原操作</button>}{['conflict','rejected'].includes(pending.phase)&&<button type="button" disabled={!active} onClick={discard}>放弃该命令，刷新后再编辑</button>}<button type="button" onClick={()=>{try{exportPending(projectId,pending.entry);}catch{setError('未能导出待处理命令，请保留本页后重试。');}}}>导出原待处理命令 JSON</button></div><small>切换工作区或关闭页面前，可手动导出供自己留存；此文件不是保存成功回执。</small></section>}
    {!capabilities?<div className="line-comments-empty"><span>01 / 连接能力</span><h2>{busy.capabilities?'正在读取评论能力…':'等待读取评论能力'}</h2><p>只有服务明确接入后才会读取台词与讨论。</p></div>:!capabilities.enabled?<div className="line-comments-empty"><span>LINE COMMENTS</span><h2>台词评论工作台待接入</h2><p>项目评论能力尚未配置；当前不能读取或提交评论。</p></div>:<>
      {!canWrite&&<p className="line-comments-readonly">当前仅供阅读 · {capabilities.reason==='writes_disabled'?'宿主尚未开启评论写入。':'当前身份没有评论写入能力。'}</p>}
      <div className="line-comments-grid"><aside className="line-comments-lines"><div className="line-comments-section-title"><h2>原生台词</h2><span>{linePage?.targeted?'指定台词':'每页 20 条'}</span></div>{linePage&&<p className="line-comments-small">快照 {linePage.snapshot.snapshotRevision} / 写版本 {linePage.snapshot.writeVersion}</p>}{stale&&<p className="line-comments-error">来源版本已变化，请刷新台词后重新选择范围。</p>}
        <button type="button" className="line-comments-all" aria-pressed={allThreads} disabled={!active||locked||busy.threads} onClick={()=>{allThreadsRef.current=true;setAllThreads(true);invalidate('threads');clearDetail();setSelectedThread(null);setThreads(null);void loadThreads(undefined,status);}}>全部台词讨论 · 含已删除来源</button>
        {!linePage?.lines.length?<p className="line-comments-small">{busy.lines?'正在读取真实台词…':'本页没有原生台词。'}</p>:<ol>{linePage.lines.map(line=><li key={line.id}><button type="button" aria-pressed={line.id===lineId} disabled={locked||!active||busy.lines} onClick={()=>chooseLine(line)}><span>{voice[line.kind]} · v{line.version}</span><strong>{line.text}</strong><small>{line.locked?'已锁定 · 仍可评论':'未锁定'}</small></button></li>)}</ol>}
        {linePage&&!linePage.targeted&&<div className="line-comments-pager"><button type="button" disabled={!active||locked||busy.lines||linePage.index===0} onClick={()=>{const index=linePage.index-1;void loadLines(linePage.cursors[index],linePage.cursors,index);}}>上一页</button><span>第 {linePage.index+1} 页</span><button type="button" disabled={!active||locked||busy.lines||!linePage.snapshot.nextCursor} onClick={()=>{const cursor=linePage.snapshot.nextCursor;if(cursor)void loadLines(cursor,[...linePage.cursors.slice(0,linePage.index+1),cursor],linePage.index+1);}}>下一页</button></div>}
      </aside><section className="line-comments-content">{selected&&linePage?<><div className="line-comments-source"><header><span>{voice[selected.kind]}</span><strong>{selected.locked?'台词已锁定；评论仍可创建':'精确版本选区'}</strong></header><label htmlFor={selectionId}>在原文中选择文字，或填写下方 UTF-16 范围</label><textarea id={selectionId} readOnly disabled={!active||!!busy.lines} value={selected.text} rows={5} onSelect={event=>{if(!locked&&!busy.lines){setStart(String(event.currentTarget.selectionStart));setEnd(String(event.currentTarget.selectionEnd));}}}/><p className="line-comments-small"><code>{selected.id}</code> · v{selected.version} · 节拍 <code>{selected.beat_id}</code> · 说话人 <code>{selected.speaker_id}</code></p>
          <div className="line-comments-range"><label>start<input type="number" min={0} step={1} value={start} disabled={locked||!active||busy.lines} onChange={event=>setStart(event.target.value)}/></label><label>end<input type="number" min={1} step={1} value={end} disabled={locked||!active||busy.lines} onChange={event=>setEnd(event.target.value)}/></label><span>UTF-16 [start, end) · 最多 2000 单元</span></div>{end&&!validRange&&<p className="line-comments-error">请选择真实、非空的范围，不能切开代理对，也不能超出原文。</p>}{validRange&&<blockquote>{quote}</blockquote>}
          <label className="line-comments-compose">新讨论正文<textarea value={body} maxLength={4000} rows={4} disabled={!active||!canWrite||locked||busy.lines} onChange={event=>setBody(event.target.value)} placeholder="针对这一版本、这一处台词留下具体意见。"/><small>{body.length}/4000</small></label><button type="button" disabled={!active||!canWrite||locked||busy.lines||stale||!validRange||!validBody(body,4000)} onClick={create}>创建精确选区讨论</button>
          {expectedTenantId&&expectedUserId&&createDraftTarget&&<LineCommentDraftPane owner={{tenantId:expectedTenantId,projectKey:projectId,subjectId:expectedUserId}} target={createDraftTarget} binding={linePage} sourceEpoch={epochs.current.lines} snapshot={{kind:'create',body,start,end}} active={active} blocked={locked||Object.values(busy).some(Boolean)} editable={canWrite&&!stale} onApply={restoreDraft}/>}
        </div></>:!allThreads?<div className="line-comments-empty"><span>02 / 精确锚点</span><h2>选择一条真实台词</h2><p>左侧保留四种声音与原生版本，再从原文选出讨论范围。</p></div>:null}
        {(allThreads||selected)&&discussionList}
        {header&&<section className="line-comments-discussion"><header><div><span>{header.status==='open'?'进行中的讨论':'已解决的讨论'} · 修订 {header.revision}</span><h2>围绕这一处，继续讨论。</h2></div><button type="button" disabled={!active||busy.detail||pending?.phase==='sending'} onClick={()=>{void loadThread(header.threadId,false);}}>重读讨论头</button></header><blockquote>{header.anchor.quote}</blockquote><p className="line-comments-source-state" data-changed={header.sourceState!=='current'}>{sourceState[header.sourceState]} · 当前台词版本 {header.currentLineVersion??'已删除'}。评论仍固定在原版本 v{header.anchor.lineVersion}，不会自动移锚。</p><details><summary>原始锚点与读取版本</summary><dl>{Object.entries(header.anchor).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}<div><dt>currentSnapshotRevision</dt><dd>{header.currentSnapshotRevision}</dd></div><div><dt>currentWriteVersion</dt><dd>{header.currentWriteVersion}</dd></div></dl></details>
          <LineCommentHistoryPane client={client} generation={generation} projectId={projectId} header={header} active={active} blocked={locked||!!busy.detail} onFailure={problem=>failure.current(problem)}/>
          {expectedTenantId&&expectedUserId&&<LineCommentExportPane client={client} generation={generation} projectId={projectId} tenantId={expectedTenantId} subjectId={expectedUserId} header={header} active={active} blocked={locked||!!busy.detail} onFailure={problem=>failure.current(problem)}/>}
          {expectedTenantId&&expectedUserId&&threadDraftTarget&&<LineCommentDraftPane owner={{tenantId:expectedTenantId,projectKey:projectId,subjectId:expectedUserId}} target={threadDraftTarget} binding={header} sourceEpoch={epochs.current.detail} snapshot={{kind:'thread',reply,reason}} active={active} blocked={locked||Object.values(busy).some(Boolean)} editable={canWrite} onApply={restoreDraft}/>}
          <div className="line-comments-tabs" role="group" aria-label="讨论记录类型">{(['comments','events'] as const).map(value=><button type="button" key={value} aria-pressed={section===value} disabled={!active||busy[value]} onClick={()=>{setSection(value);if(messages[value]?.page.threadRevision!==header.revision)void loadMessages(header,value);}}>{value==='comments'?`评论 ${header.commentCount}`:`状态事件 ${header.eventCount}`}</button>)}</div>
          {shown?.page.threadRevision===header.revision?<><ol className="line-comments-messages">{section==='comments'?shown.page.comments.map(comment=><li key={comment.commentId}><header><strong>{comment.author.label}</strong><span>{comment.createdAt}</span></header><p>{comment.body}</p><small>{comment.author.userId} · {comment.commentId}</small>{onAgentComment&&hasWorkbenchAgentMention(comment.body)&&<button type="button" disabled={!active||locked||reading||header.sourceState!=='current'||!expectedTenantId||!expectedUserId} onClick={()=>handoffComment(comment.commentId)}>将这条 @Agent 评论交给分镜任务稿</button>}</li>):shown.page.events.map(event=><li key={event.operationId}><header><strong>{event.author.label} · {event.kind==='resolve'?'解决讨论':'重新打开'}</strong><span>{event.at}</span></header><p>{event.reason}</p><small>{event.author.userId} · {event.operationId}</small></li>)}</ol>{shown.page.total===0&&<p className="line-comments-small">该修订没有状态事件。</p>}<div className="line-comments-pager"><button type="button" disabled={!active||busy[section]||shown.index===0} onClick={()=>{const index=shown.index-1;void loadMessages(header,section,shown.cursors[index],shown.cursors,index);}}>上一页记录</button><span>第 {shown.index+1} 页 · 完整 {shown.page.total} 条 · 固定修订 {shown.page.threadRevision}</span><button type="button" disabled={!active||busy[section]||!shown.page.nextCursor} onClick={()=>{const cursor=shown.page.nextCursor;if(cursor)void loadMessages(header,section,cursor,[...shown.cursors.slice(0,shown.index+1),cursor],shown.index+1);}}>下一页记录</button></div></>:<button type="button" disabled={!active||busy[section]} onClick={()=>{void loadMessages(header,section);}}>读取修订 {header.revision} 的{section==='comments'?'评论':'状态事件'}</button>}
          {header.status==='open'?<div className="line-comments-reply"><label className="line-comments-compose">回复这条讨论<textarea value={reply} maxLength={4000} rows={4} disabled={!active||!canWrite||locked} onChange={event=>setReply(event.target.value)}/><small>{reply.length}/4000</small></label><button type="button" disabled={!active||!canWrite||locked||!validBody(reply,4000)} onClick={respond}>提交回复</button></div>:<p className="line-comments-readonly">讨论已解决；需要先填写理由重新打开，再回复。</p>}
          <div className="line-comments-status-form"><label className="line-comments-compose">{header.status==='open'?'解决讨论的理由':'重新打开的理由'}<textarea value={reason} maxLength={500} rows={3} disabled={!active||!canWrite||locked} onChange={event=>setReason(event.target.value)}/><small>{reason.length}/500</small></label><button type="button" disabled={!active||!canWrite||locked||!validBody(reason,500)} onClick={changeStatus}>{header.status==='open'?'记录理由并解决':'记录理由并重新打开'}</button></div>
        </section>}
        {receipt&&<details className="line-comments-receipt"><summary>最近已确认的原操作回执 · 动作修订 {receipt.threadRevision}</summary><p>这是动作发生时的修订；讨论当前头需另行读取，不能把旧回执当作当前状态。</p><pre>{JSON.stringify(receipt,null,2)}</pre></details>}
      </section></div>
    </>}<footer className="line-comments-footer"><span>CAMERY / LINE NOTES</span><span>同项目内切换标签保留本页；切换工作区前请导出尚未确认的原命令。</span></footer>
  </section>;
}
