import {useEffect,useRef,useState} from 'react';
import {CrewTaskSchema,type CrewTask} from '@camery/ir/crew';
import {snapshotJson} from '@camery/methods/json';
import {ApiError,type ApiClient} from './api.js';
import {crewTaskStatusLabels,crewAgentName} from './crew-task-presentation.js';
import './crew-task-relations.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;selection:CrewTask|null;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onOpenQuestions:(task:CrewTask)=>void;onOpenIssues:(task:CrewTask)=>void}
interface Frame{task:CrewTask;via:'selected'|'parent'|'dependency';from:{taskId:string;revision:number}|null}
const PAGE_SIZE=20,MAX_PATH=64;
function captureTask(input:unknown):CrewTask{
  let task:CrewTask;try{task=CrewTaskSchema.parse(snapshotJson(input,983040,1000));}catch{throw new ApiError('BAD_RESPONSE');}
  if(task.parentId===task.taskId||task.dependencies.includes(task.taskId)||new Set(task.dependencies).size!==task.dependencies.length||new Set(task.blockedBy).size!==task.blockedBy.length||new Set(task.objectIds).size!==task.objectIds.length||task.blockedBy.some(id=>!task.dependencies.includes(id)))throw new ApiError('BAD_RESPONSE');return task;
}
function problemText(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({NOT_FOUND:'本次没有读到该原任务；这不证明任务从未执行。',BAD_RESPONSE:'任务、任务树或关系记录不完整，未把返回内容作为可靠任务展示。',CONFLICT:'任务关系已经变化，请从原任务重新读取。',UNAUTHENTICATED:'会话已不可用，请重新连接工作区。',FORBIDDEN:'当前身份没有读取此任务的权限。',INPUT_LIMIT:'原任务超出阅读预算，没有显示截断任务。',STORAGE_FAILED:'原任务暂不可用，请明确重试。'} as Record<string,string>)[code]??'暂时无法可靠读取原任务，请明确重试。';
}

export function CrewTaskRelationsPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,selection:props.selection,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId||scope.current.selection!==props.selection)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,selection:props.selection,key:scope.current.key+1};
  return <RelationsSession key={scope.current.key} {...props}/>;
}
function RelationsSession({client,projectId,selection,active,blocked,onFailure,onOpenQuestions,onOpenIssues}:Props){
  const [path,setPath]=useState<Frame[]>([]),[dependencyPage,setDependencyPage]=useState(0),[objectPage,setObjectPage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[rawOpen,setRawOpen]=useState(false);
  const alive=useRef(true),visible=useRef(active),locked=useRef(blocked),latest=useRef(selection),controller=useRef<AbortController|null>(null),epoch=useRef(0),frames=useRef<Frame[]>([]),failure=useRef(onFailure);
  visible.current=active;locked.current=blocked;latest.current=selection;failure.current=onFailure;
  const available=active&&!blocked&&!busy,currentFrame=path.at(-1),task=currentFrame?.task;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  const resetPages=()=>{setDependencyPage(0);setObjectPage(0);setRawOpen(false);};
  const publish=(next:Frame[])=>{frames.current=next;setPath(next);resetPages();};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{cancel();publish([]);setError('');setNotice('');},[selection]);
  useEffect(()=>{if(!active||blocked)cancel();},[active,blocked]);
  const read=async(via:Frame['via'],targetId:string,from?:Frame)=>{
    const root=latest.current;if(!alive.current||!visible.current||locked.current||!root)return;
    const prior=frames.current;
    if(via!=='selected'&&(!from||prior.at(-1)!==from||!(via==='parent'?from.task.parentId===targetId:from.task.dependencies.includes(targetId))))return;
    if(via!=='selected'&&prior.some(frame=>frame.task.taskId===targetId)){setNotice('该任务已在阅读路径中，请先返回对应层，再继续阅读。');return;}
    if(via!=='selected'&&prior.length>=MAX_PATH){setNotice('本次阅读路径已达 64 层，请返回已有层或从原任务重新读取。');return;}
    cancel();const ticket=epoch.current,abort=new AbortController();controller.current=abort;setBusy(true);setError('');setNotice('');
    const current=()=>alive.current&&visible.current&&!locked.current&&latest.current===root&&epoch.current===ticket&&!abort.signal.aborted&&frames.current===prior;
    try{
      const source=captureTask(root);if(via==='selected'&&targetId!==source.taskId)throw new ApiError('INVALID_REQUEST');
      const result=await client.crewTasks(projectId,{taskId:targetId,limit:1},abort.signal);if(!current())return;
      if(result.projectId!==projectId||result.nextCursor!==null||result.total>1||result.items.length!==result.total)throw new ApiError('BAD_RESPONSE');
      if(result.total===0)throw new ApiError('NOT_FOUND');const actual=captureTask(result.items[0]);
      if(actual.taskId!==targetId||actual.treeId!==source.treeId||from&&actual.treeId!==from.task.treeId)throw new ApiError('BAD_RESPONSE');
      publish([...(via==='selected'?[]:prior),{task:actual,via,from:from?{taskId:from.task.taskId,revision:from.task.revision}:null}]);setNotice(via==='selected'?'已明确读取原任务的本次状态；卡片和其他任务可能来自不同读取时刻。':'已沿原任务记录中的关系读取这一项；各任务状态是分次观察，不代表整棵任务树的同时快照。');
    }catch(problem){if(current()){setError(problemText(problem));if(problem instanceof ApiError&&['BAD_RESPONSE','CONFLICT'].includes(problem.code))publish([]);if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))failure.current(problem);}}
    finally{if(alive.current&&epoch.current===ticket){controller.current=null;setBusy(false);}}
  };
  const backTo=(index:number)=>{if(!available||!Number.isInteger(index)||index<0||index>=frames.current.length)return;cancel();publish(frames.current.slice(0,index+1));setError('');setNotice('已回到先前读取的任务记录；需要最新状态时请从原任务重新读取。');};
  if(!selection)return null;
  return <section className="crew-task-relations" aria-label="任务关系逐项阅读">
    <header><div><p>CREW / TASK RELATIONS</p><h2>看清这一步在等谁。</h2></div><button type="button" disabled={!available} onClick={()=>{void read('selected',selection.taskId);}}>明确读取原任务</button></header>
    <p>原任务 <code>{selection.taskId}</code> · 任务树 <code>{selection.treeId}</code></p><p>只读取你选择的这一项，不递归加载整棵树，不创建、恢复或调度任务。待决回答和草稿保留原内容。</p>
    {busy&&<p role="status">正在读取这一项原任务…</p>}{error&&<p className="crew-task-relations-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {path.length>0&&<nav aria-label="任务阅读路径">{path.map((frame,index)=><button type="button" key={`${index}:${frame.task.taskId}`} disabled={!available||index===path.length-1} aria-current={index===path.length-1?'page':undefined} onClick={()=>backTo(index)}>{index+1}. {frame.task.taskId}</button>)}</nav>}
    {task&&currentFrame&&<div key={`${task.taskId}:${task.revision}`}><header><h3>{crewAgentName(task.agent.id)} · {task.agent.version}</h3><strong>{crewTaskStatusLabels[task.status]}</strong></header><dl><div><dt>实际 taskId</dt><dd>{task.taskId}</dd></div><div><dt>任务树 / 原修订</dt><dd>{task.treeId} / {task.revision}</dd></div><div><dt>待决问题 / 审阅意见</dt><dd>{task.openQuestions} / {task.issueCount}</dd></div></dl>
      {currentFrame.from&&<p>来自 {currentFrame.from.taskId} 的修订 {currentFrame.from.revision} · {currentFrame.via==='parent'?'父任务关系':'前置依赖关系'}。</p>}
      {task.errorCode&&<p className="crew-task-relations-error">原 errorCode：{task.errorCode}</p>}
      <section><h3>父任务</h3>{task.parentId?<button type="button" disabled={!available} onClick={()=>{void read('parent',task.parentId!,currentFrame);}}>{task.parentId} · 明确读取</button>:<p>原记录没有父任务。</p>}</section>
      <section><h3>前置依赖 · {task.dependencies.length} 项</h3><p>原记录列出 {task.blockedBy.length} 项尚未满足的前置；这不表示它们失败，也不证明当前任务没有其他等待条件。</p>{task.dependencies.length?<><ol start={dependencyPage*PAGE_SIZE+1}>{task.dependencies.slice(dependencyPage*PAGE_SIZE,(dependencyPage+1)*PAGE_SIZE).map(id=><li key={id}><code>{id}</code><span>{task.blockedBy.includes(id)?'原读取时未满足':'原读取时未列为阻塞'}</span><button type="button" disabled={!available} onClick={()=>{void read('dependency',id,currentFrame);}}>读取这个前置任务</button></li>)}</ol><nav aria-label="前置依赖分页"><button type="button" disabled={!available||dependencyPage===0} onClick={()=>setDependencyPage(value=>value-1)}>上一组依赖</button><span>第 {dependencyPage+1} / {Math.ceil(task.dependencies.length/PAGE_SIZE)} 组</span><button type="button" disabled={!available||(dependencyPage+1)*PAGE_SIZE>=task.dependencies.length} onClick={()=>setDependencyPage(value=>value+1)}>下一组依赖</button></nav></>:<p>原记录没有列出前置依赖，不据此推断任务已经可运行。</p>}</section>
      <section><h3>关联对象 · {task.objectIds.length} 项</h3>{task.objectIds.length?<><ul>{task.objectIds.slice(objectPage*PAGE_SIZE,(objectPage+1)*PAGE_SIZE).map(id=><li key={id}><code>{id}</code></li>)}</ul><nav aria-label="任务关联对象分页"><button type="button" disabled={!available||objectPage===0} onClick={()=>setObjectPage(value=>value-1)}>上一组对象</button><span>第 {objectPage+1} / {Math.ceil(task.objectIds.length/PAGE_SIZE)} 组</span><button type="button" disabled={!available||(objectPage+1)*PAGE_SIZE>=task.objectIds.length} onClick={()=>setObjectPage(value=>value+1)}>下一组对象</button></nav></>:<p>原记录没有列出对象定位。</p>}</section>
      <footer><button type="button" disabled={!available} onClick={()=>onOpenQuestions(task)}>查看这个任务的待决问题</button><button type="button" disabled={!available} onClick={()=>onOpenIssues(task)}>读取这个任务的原审阅意见</button><details key={`raw:${task.taskId}:${task.revision}:${path.length}`} onToggle={event=>setRawOpen(event.currentTarget.open)}><summary>完整任务阅读记录 JSON</summary>{rawOpen&&<pre>{JSON.stringify(task,null,2)}</pre>}</details></footer>
    </div>}
  </section>;
}
