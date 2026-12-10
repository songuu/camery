import {useEffect,useRef,useState} from 'react';
import {useInfiniteQuery,useQuery,useQueryClient} from '@tanstack/react-query';
import type {CrewQuestion,CrewTask,CrewTaskStatus} from '@camery/ir/crew';
import {ApiError} from './api.js';
import type {ApiClient} from './api.js';
import {CrewQuestionRecordPane} from './CrewQuestionRecordPane.js';
import {CrewAnswerDraftPane} from './CrewAnswerDraftPane.js';
import {CrewIssuesPane} from './CrewIssuesPane.js';
import {CrewTaskRelationsPane} from './CrewTaskRelationsPane.js';
import {crewTaskStatusLabels as statusLabels,crewAgentName as agentName} from './crew-task-presentation.js';
import {captureCrewAnswerPending,confirmCrewAnswerPending,exportCrewAnswerPending,type CrewAnswerPending,type CrewAnswerConfirmation} from './crew-answer-pending.js';
import './crew-styles.css';
import './crew-answer-recovery-styles.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId?:string;expectedUserId?:string;initialAnswerPending?:CrewAnswerPending|undefined;onAnswerPendingChange?:((entry:CrewAnswerPending|null)=>void)|undefined;incomingTask?:{readonly sequence:number;readonly taskId:string}|null;active:boolean;onFailure:(problem:unknown)=>void}
const questionKey=(question:Pick<CrewQuestion,'taskId'|'questionId'>)=>JSON.stringify([question.taskId,question.questionId]);
function issueText(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAVAILABLE:'剧组工作台尚未接入。',NOT_FOUND:'任务或问题已不存在，请刷新。',CONFLICT:'该问题已有回答或已变化，请刷新后查看。',NETWORK_FAILED:'连接中断，回答结果暂时未知。',TIMEOUT:'响应超时，回答结果暂时未知。',STORAGE_FAILED:'剧组记录暂不可用，请稍后重试。',BAD_RESPONSE:'服务响应不完整，回答结果暂时未知。'} as Record<string,string>)[code]??'操作未完成，请稍后重试。';}

export function CrewPane(props:Props){const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};return <CrewSession key={scope.current.key} {...props}/>;}
function CrewSession({client,generation,projectId,expectedTenantId,expectedUserId,initialAnswerPending,onAnswerPendingChange,incomingTask,active,onFailure}:Props){
  const restored=initialAnswerPending?.tenantId===expectedTenantId&&initialAnswerPending?.userId===expectedUserId&&initialAnswerPending?.projectId===projectId?initialAnswerPending:null;
  const cache=useQueryClient(),[section,setSection]=useState<'questions'|'tasks'>('questions'),[questionStatus,setQuestionStatus]=useState<'open'|'answered'>('open'),[taskStatus,setTaskStatus]=useState<CrewTaskStatus|''>(''),[agentFilter,setAgentFilter]=useState(''),[taskFilter,setTaskFilter]=useState<string|null>(null),[selected,setSelected]=useState<string|null>(null),[drafts,setDrafts]=useState<Record<string,{digest:string;value:string}>>({}),[notice,setNotice]=useState<string|null>(null),[error,setError]=useState<string|null>(null),[sending,setSending]=useState(false),[uncertain,setUncertain]=useState(!!restored);
  const [entry,setEntry]=useState<CrewAnswerPending|null>(restored??null),[confirming,setConfirming]=useState(false),[knownRejected,setKnownRejected]=useState(false),[confirmation,setConfirmation]=useState<Extract<CrewAnswerConfirmation,{kind:'matched'}>|null>(null);
  const [selectedIssueTask,setSelectedIssueTask]=useState<Pick<CrewTask,'taskId'|'treeId'>|null>(null);
  const [selectedRelationTask,setSelectedRelationTask]=useState<CrewTask|null>(null);
  const [exactTask,setExactTask]=useState<string|null>(null),[handledIncoming,setHandledIncoming]=useState<number|null>(null);
  const pending=useRef<CrewAnswerPending|null>(restored??null),unknown=useRef(!!restored),posting=useRef(false),readingConfirmation=useRef(false),proofController=useRef<AbortController|null>(null),alive=useRef(true),visible=useRef(active),operation=useRef(0),callbacks=useRef({onFailure,onAnswerPendingChange});
  visible.current=active;callbacks.current={onFailure,onAnswerPendingChange};
  const publish=(value:CrewAnswerPending|null)=>{pending.current=value;setEntry(value);callbacks.current.onAnswerPendingChange?.(value);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current++;proofController.current?.abort();};},[]);
  useEffect(()=>{if(!active)proofController.current?.abort();},[active]);
  useEffect(()=>{if(restored&&!pending.current&&!posting.current){pending.current=restored;setEntry(restored);unknown.current=true;setUncertain(true);}},[restored]);
  const prefix=['crew',generation,projectId] as const;
  const capabilities=useQuery({queryKey:[...prefix,'capabilities'],enabled:active,queryFn:({signal})=>client.crewCapabilities(projectId,signal),retry:false});
  const enabled=active&&capabilities.data?.enabled===true;
  const summary=useQuery({queryKey:[...prefix,'summary'],enabled,queryFn:({signal})=>client.crewSummary(projectId,signal),refetchInterval:enabled?20000:false,retry:false});
  const questions=useInfiniteQuery({queryKey:[...prefix,'questions',questionStatus,taskFilter],enabled:enabled&&section==='questions',initialPageParam:undefined as string|undefined,
    queryFn:({signal,pageParam})=>client.crewQuestions(projectId,{status:questionStatus,...(taskFilter?{taskId:taskFilter}:{}),...(pageParam?{cursor:pageParam}:{})},signal),getNextPageParam:page=>page.nextCursor??undefined,retry:false});
  const tasks=useInfiniteQuery({queryKey:[...prefix,'tasks',taskStatus,agentFilter,exactTask],enabled:enabled&&section==='tasks',initialPageParam:undefined as string|undefined,
    queryFn:({signal,pageParam})=>client.crewTasks(projectId,{...(exactTask?{taskId:exactTask}:{}),...(taskStatus?{status:taskStatus}:{}),...(agentFilter.trim()?{agentId:agentFilter.trim()}:{}),...(pageParam?{cursor:pageParam}:{})},signal),getNextPageParam:page=>page.nextCursor??undefined,retry:false});
  const records=questions.data?.pages.flatMap(page=>page.items)??[],taskRows=tasks.data?.pages.flatMap(page=>page.items)??[];
  const question=entry?.question??records.find(item=>questionKey(item)===selected)??null;
  const key=question?questionKey(question):null,draft=entry?entry.command.value:key&&drafts[key]?.digest===question?.questionDigest?drafts[key]!.value:'';
  const draftOwner=useRef({question,key,draft,canAnswer:capabilities.data?.canAnswer===true});draftOwner.current={question,key,draft,canAnswer:capabilities.data?.canAnswer===true};
  const busy=capabilities.isFetching||summary.isFetching||questions.isFetching||tasks.isFetching;
  const problem=capabilities.error??summary.error??questions.error??tasks.error;
  useEffect(()=>{if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))onFailure(problem);},[problem,onFailure]);
  const refresh=()=>{setError(null);void cache.invalidateQueries({queryKey:prefix});};
  const setDraft=(value:string)=>{if(question&&key&&!pending.current)setDrafts(current=>({...current,[key]:{digest:question.questionDigest,value}}));};
  const restoreDraft=(value:string,expected:CrewQuestion,baseline:string):boolean=>{
    const actual=draftOwner.current;
    if(!alive.current||!visible.current||posting.current||readingConfirmation.current||pending.current||!actual.canAnswer||!expectedTenantId||!expectedUserId||actual.question!==expected||actual.question!==question||actual.key!==key||actual.draft!==baseline||expected.status!=='open'||!expected.answerable||value.length>8000||expected.choices.length>0&&value!==''&&!expected.choices.includes(value))return false;
    setDraft(value);return true;
  };
  const acknowledged=(original:CrewAnswerPending,result:Extract<CrewAnswerConfirmation,{kind:'matched'}>)=>{
    if(pending.current!==original)return;publish(null);unknown.current=false;setUncertain(false);setKnownRejected(false);setSelected(null);setConfirmation(result);
    setDrafts(current=>{const copy={...current};delete copy[questionKey(original.question)];return copy;});setNotice('已确认原回答人与完整回答内容一致。通知状态仅表示记录，不代表任务已恢复执行。');void cache.invalidateQueries({queryKey:prefix});
  };
  const notConfirmed=(result:Exclude<CrewAnswerConfirmation,{kind:'matched'}>)=>{setNotice(result.kind==='open'?'本次读取尚未见已保存回答；这不证明原提交从未写入，原命令继续保留。':'已读取的原回答与本命令不一致，未认定提交成功；原命令继续保留。');};
  const answer=async()=>{
    if(!visible.current||posting.current||readingConfirmation.current||!capabilities.data?.canAnswer||!question?.answerable)return;
    let original=pending.current;
    if(!original){if(!expectedTenantId||!expectedUserId){setError('请等当前工作区身份读取完成，再保存回答。');return;}try{original=captureCrewAnswerPending({tenantId:expectedTenantId,projectId,userId:expectedUserId},question,draft);}catch{setError('原问题或回答不符合提交条件，请保留草稿并明确修正。');return;}unknown.current=false;setConfirmation(null);publish(original);}
    const captured=original,priorUnknown=unknown.current,job=++operation.current;posting.current=true;setSending(true);setError(null);setNotice(null);setKnownRejected(false);let receivedResponse=false;
    const current=()=>alive.current&&operation.current===job&&pending.current===captured;
    try{
      const saved=await client.crewAnswer(projectId,captured.command);receivedResponse=true;if(!current())return;
      const result=await confirmCrewAnswerPending(client,captured,saved,undefined,()=>current()&&visible.current);if(!current())return;
      if(result.kind==='matched')acknowledged(captured,result);else{unknown.current=true;setUncertain(true);notConfirmed(result);}
    }catch(failure){if(!current())return;
      const rejected=!receivedResponse&&!priorUnknown&&failure instanceof ApiError&&['CONFLICT','NOT_FOUND','INVALID_INPUT','INVALID_REQUEST','UNAVAILABLE','INPUT_LIMIT'].includes(failure.code);
      unknown.current=priorUnknown||!rejected;setUncertain(unknown.current);setKnownRejected(rejected);setError(failure instanceof ApiError&&failure.code==='CANCELLED'?'原提交结果尚未完整确认；切回此页后可读取原回答，或用原命令重试。':issueText(failure));
      if(failure instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(failure.code))callbacks.current.onFailure(failure);
    }finally{posting.current=false;if(alive.current&&operation.current===job)setSending(false);}
  };
  const confirmSaved=async()=>{
    const original=pending.current;if(!original||!visible.current||posting.current||readingConfirmation.current)return;const job=++operation.current,controller=new AbortController();proofController.current=controller;readingConfirmation.current=true;setConfirming(true);setError(null);setNotice(null);
    const current=()=>alive.current&&operation.current===job&&pending.current===original;
    try{const result=await confirmCrewAnswerPending(client,original,undefined,controller.signal,()=>current()&&visible.current);if(!current())return;if(result.kind==='matched')acknowledged(original,result);else notConfirmed(result);}
    catch(failure){if(current()){if(!(failure instanceof ApiError&&failure.code==='CANCELLED'))setError(issueText(failure));if(failure instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(failure.code))callbacks.current.onFailure(failure);}}
    finally{readingConfirmation.current=false;if(proofController.current===controller)proofController.current=null;if(alive.current&&operation.current===job)setConfirming(false);}
  };
  const discard=(keepDraft=false)=>{
    const original=pending.current;if(!original||posting.current||readingConfirmation.current||keepDraft&&unknown.current)return;
    if(keepDraft){setDrafts(current=>({...current,[questionKey(original.question)]:{digest:original.question.questionDigest,value:original.command.value}}));setSelected(questionKey(original.question));}
    else{setDrafts(current=>{const copy={...current};delete copy[questionKey(original.question)];return copy;});setSelected(null);}
    publish(null);unknown.current=false;setUncertain(false);setKnownRejected(false);setError(null);setNotice(keepDraft?'已将原回答留作同一原问题的草稿，请明确刷新并修正后再提交。':'仅移除了本地原命令，没有撤销可能已保存的回答。');void cache.invalidateQueries({queryKey:prefix});
  };
  const selectQuestion=(item:CrewQuestion)=>{if(!pending.current){setSelected(questionKey(item));setError(null);setNotice(null);}};
  const openTaskQuestions=(task:CrewTask)=>{if(!pending.current){setTaskFilter(task.taskId);setQuestionStatus('open');setSection('questions');setSelected(null);}};
  return <section className="crew-workspace" aria-label="剧组与问题收件箱">
    <header className="crew-header"><div><p className="crew-eyebrow">CAMERY / PRODUCTION DESK</p><h1>让每个问题，都有人接住。</h1><p className="crew-lead">把待决问题、任务依赖和剧组进度放在同一张工作台。</p></div><button type="button" className="crew-refresh" disabled={busy||sending||confirming} onClick={refresh}>{busy?'正在更新…':'刷新工作台'}</button></header>
    {(error||problem)&&<p className="crew-message crew-error" role="alert">{error??issueText(problem)}</p>}
    {notice&&<p className="crew-message" role="status">{notice}</p>}
    {incomingTask&&handledIncoming!==incomingTask.sequence&&<aside className="crew-message"><p>已带入质量消息的原任务 {incomingTask.taskId}；接受后才读取精确任务，保留原回答与草稿。</p><button type="button" disabled={!active||sending||confirming||!!pending.current} onClick={()=>{setSection('tasks');setTaskStatus('');setAgentFilter('');setExactTask(incomingTask.taskId);setHandledIncoming(incomingTask.sequence);}}>定位原质量任务</button></aside>}
    {exactTask&&<p className="crew-message">精确任务：{exactTask} <button type="button" disabled={!active||sending||confirming||!!pending.current} onClick={()=>setExactTask(null)}>清除精确任务筛选</button></p>}
    {entry&&<section className="crew-answer-recovery" aria-label="原待确认回答"><h2>{sending?'正在发送并确认原回答':uncertain?'原回答结果尚未确认':knownRejected?'原回答收到明确拒绝':'保留的原回答'}</h2><p>原租户 {entry.tenantId} · 项目 {entry.projectId} · 回答人 {entry.userId}</p><p>原任务 <code>{entry.command.taskId}</code> · 问题 <code>{entry.command.questionId}</code></p><code>{entry.command.expectedQuestionDigest}</code><details><summary>原问题与冻结命令</summary><p>{entry.question.prompt}</p><pre>{JSON.stringify(entry.command,null,2)}</pre></details><p>只会用原问题摘要和同一完整回答重试。切换或断开不会自动重发；关闭窗口前请导出留存。移除本地记录不撤销可能已保存的回答。</p><div className="crew-answer-recovery-actions"><button type="button" disabled={!active||sending||confirming} onClick={()=>{void confirmSaved();}}>{confirming?'正在读取原回答…':'只读取已保存的原回答确认'}</button><button type="button" disabled={!active||sending||confirming||!capabilities.data?.canAnswer||!entry.question.answerable} onClick={()=>{void answer();}}>用原回答重试</button><button type="button" onClick={()=>{try{exportCrewAnswerPending(entry);}catch{setError('原回答未能导出，本地记录仍保留，请明确重试。');}}}>导出完整原命令</button>{knownRejected&&!uncertain&&<button type="button" disabled={sending||confirming} onClick={()=>discard(true)}>保留原回答为草稿并解除冻结</button>}<button type="button" disabled={sending||confirming} onClick={()=>discard(false)}>明确移除本地原命令</button></div></section>}
    {confirmation&&<section className="crew-answer-confirmation" aria-label="原回答确认记录"><h2>原回答内容已确认</h2><p>问题 {confirmation.questionId} · 回答人 {confirmation.actorId} · 确认来源 {confirmation.source==='answer_response'?'原回答接口的完整回执':'原存储完整回答'}</p><p>通知记录 {confirmation.delivery}；这不代表任务已经恢复或业务已通过。</p>{confirmation.recordDigest&&<code>{confirmation.recordDigest}</code>}<details><summary>已确认的完整原回答</summary><pre>{confirmation.value}</pre></details></section>}
    {capabilities.isPending?<p className="crew-empty" role="status">正在打开剧组工作台…</p>:capabilities.data?.enabled===false?<section className="crew-empty"><span className="crew-empty-mark">＋</span><h2>剧组工作台待接入</h2><p>项目的任务与问题记录接入后，会在这里集中显示。</p></section>:capabilities.data?.enabled&&<>
      <section className="crew-metrics" aria-label="项目工作概览">
        <Metric label="待决问题" value={summary.data?.questions.open} accent/>
        <Metric label="正在进行" value={summary.data?.tasks.running}/><Metric label="等待输入" value={summary.data?.tasks.waiting}/><Metric label="已完成任务" value={summary.data?.tasks.succeeded}/>
      </section>
      <div className="crew-tabs" role="group" aria-label="工作区视图"><button type="button" aria-pressed={section==='questions'} disabled={!!entry||sending||confirming} onClick={()=>setSection('questions')}>Question 收件箱<span>{summary.data?.questions.open??'—'}</span></button><button type="button" aria-pressed={section==='tasks'} disabled={!!entry||sending||confirming} onClick={()=>setSection('tasks')}>剧组面板<span>{summary.data?.tasks.total??'—'}</span></button></div>
      {section==='questions'?<>
        <div className="crew-toolbar"><div className="crew-status-switch"><button type="button" aria-pressed={questionStatus==='open'} disabled={!!pending.current} onClick={()=>{setQuestionStatus('open');setSelected(null);}}>待回答</button><button type="button" aria-pressed={questionStatus==='answered'} disabled={!!pending.current} onClick={()=>{setQuestionStatus('answered');setSelected(null);}}>已回答</button></div>{taskFilter&&<button type="button" disabled={!!pending.current} onClick={()=>{setTaskFilter(null);setSelected(null);}}>清除任务筛选</button>}<small>回答只用于当前问题，不代表剧本定稿。</small></div>
        <div className="crew-inbox"><section className="crew-question-list" aria-label="问题列表">{!records.length?<Empty busy={questions.isFetching} title={questionStatus==='open'?'暂时没有待决问题':'还没有已回答的问题'} text={questionStatus==='open'?'剧组需要你做决定时，问题会出现在这里。':'提交后的回答会保留在这里。'}/>:records.map(item=><button type="button" className={`crew-question-row${questionKey(item)===key?' selected':''}`} key={questionKey(item)} onClick={()=>selectQuestion(item)} disabled={!!pending.current&&questionKey(item)!==key}><span className="crew-question-meta">{agentName(item.agentId)}<span>{item.status==='open'?'待回答':'已回答'}</span></span><strong>{item.prompt}</strong><span className="crew-object-note">{item.objectIds.length?`涉及 ${item.objectIds.length} 个对象`:'项目级问题'} · {item.choices.length?`${item.choices.length} 个可选答案`:'自由回答'}</span></button>)}{questions.hasNextPage&&<button className="crew-more" type="button" disabled={questions.isFetchingNextPage} onClick={()=>{void questions.fetchNextPage();}}>加载更多问题</button>}</section>
        <section className="crew-question-detail" aria-label="问题详情">{question?<><div className="crew-detail-heading"><p className="crew-eyebrow">{agentName(question.agentId)} / {question.status==='open'?'WAITING FOR YOU':'ANSWER RECORDED'}</p><h2>{question.prompt}</h2><p className="crew-task-reference">任务 {question.taskId}</p></div>{question.objectIds.length>0&&<details className="crew-related"><summary>相关对象 · {question.objectIds.length}</summary><ul>{question.objectIds.map(object=><li key={object}>{object}</li>)}</ul></details>}
          {question.status==='answered'?<div className="crew-answer-record"><span>回答人 · {question.answer?.actorId??'—'}</span><p>{question.answer?.excerpt??'—'}</p>{question.answer?.truncated&&<small>回答较长，此处显示摘要。</small>}<small>{question.delivery==='pending'?'回答已保存，等待通知任务继续。':question.delivery==='delivered'?'已通知任务继续。':'回答已记录。'}</small></div>:<form onSubmit={event=>{event.preventDefault();void answer();}}>
            {question.choices.length>0?<fieldset disabled={sending||confirming||!!entry||!capabilities.data.canAnswer||!question.answerable}><legend>选择一个回答</legend>{question.choices.map((choice,index)=><label className={`crew-choice${draft===choice?' checked':''}`} key={choice}><input type="radio" name="crew-answer" value={choice} checked={draft===choice} onChange={()=>setDraft(choice)}/><span className="crew-choice-index">{String(index+1).padStart(2,'0')}</span><span>{choice}</span></label>)}</fieldset>:<label className="crew-answer-field">你的回答<textarea rows={7} maxLength={8000} value={draft} disabled={sending||confirming||!!entry||!capabilities.data.canAnswer||!question.answerable} onChange={event=>setDraft(event.target.value)} placeholder="写下这个问题的明确决定，也可以补充原因。"/><small>{draft.length} / 8000</small></label>}
            {expectedTenantId&&expectedUserId&&<CrewAnswerDraftPane owner={{tenantId:expectedTenantId,projectKey:projectId,subjectId:expectedUserId}} question={question} draft={draft} active={active} blocked={sending||confirming||!!entry} canEdit={capabilities.data.canAnswer&&question.answerable} onApply={restoreDraft}/>}
            {!question.answerable&&<p className="crew-readonly">当前任务所需的 Agent 版本尚未接入，暂时只能查看。</p>}{!capabilities.data.canAnswer&&<p className="crew-readonly">当前工作区只提供查看。</p>}{uncertain&&<p className="crew-uncertain" role="status">提交结果尚未确认。重试会使用原回答；确认前不能修改内容。</p>}<button className="crew-submit" type="submit" disabled={!active||sending||confirming||!expectedTenantId||!expectedUserId||!capabilities.data.canAnswer||!question.answerable||(!entry&&!draft.trim())}>{sending?'正在保存并确认…':entry?'用原回答重试':'保存回答'}</button>
          </form>}</>:<Empty busy={false} title="选一个问题，开始做决定。" text="左侧列出剧组提出的真实问题与可选答案。"/>}</section></div>
      </>:<>
        <div className="crew-toolbar"><label>任务状态<select value={taskStatus} onChange={event=>setTaskStatus(event.target.value as CrewTaskStatus|'')}><option value="">全部状态</option>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>剧组成员<input value={agentFilter} maxLength={200} onChange={event=>setAgentFilter(event.target.value)} placeholder="按 Agent 名称筛选"/></label><small>{summary.data?.issues??0} 条审阅意见 · 完成状态以任务回执为准</small></div>
        <section className="crew-task-grid" aria-label="剧组任务">{!taskRows.length?<Empty busy={tasks.isFetching} title="还没有匹配的任务" text="任务开始后，会显示负责成员、进度与依赖。"/>:taskRows.map(task=><article className={`crew-task-card status-${task.status}`} key={task.taskId}><header><span className="crew-eyebrow">{agentName(task.agent.id)} · v{task.agent.version}</span><span className={`crew-status is-${task.status}`}>{statusLabels[task.status]}</span></header><h2>{task.taskId}</h2><p className="crew-task-tree">任务树 {task.treeId}</p><dl><div><dt>关联对象</dt><dd>{task.objectIds.length}</dd></div><div><dt>审阅意见</dt><dd>{task.issueCount}</dd></div><div><dt>依赖任务</dt><dd>{task.dependencies.length}</dd></div></dl>{task.blockedBy.length>0&&<details className="crew-dependencies"><summary>等待 {task.blockedBy.length} 项前置任务</summary><ul>{task.blockedBy.map(item=><li key={item}>{item}</li>)}</ul></details>}{task.errorCode&&<p className="crew-task-error">任务需处理 · {task.errorCode}</p>}<button type="button" className="crew-task-questions" disabled={!active||sending||confirming||!!entry||!expectedTenantId||!expectedUserId} onClick={()=>setSelectedRelationTask(task)}>阅读父任务与前置依赖 <span aria-hidden="true">↘</span></button><button type="button" className="crew-task-questions" disabled={!active||!expectedTenantId||!expectedUserId} onClick={()=>setSelectedIssueTask({taskId:task.taskId,treeId:task.treeId})}>读取原审阅意见 <span aria-hidden="true">↘</span></button>{task.openQuestions>0&&<button type="button" className="crew-task-questions" disabled={!!pending.current} onClick={()=>openTaskQuestions(task)}>查看 {task.openQuestions} 个待决问题 <span aria-hidden="true">↗</span></button>}</article>)}</section>{tasks.hasNextPage&&<button className="crew-more" type="button" disabled={tasks.isFetchingNextPage} onClick={()=>{void tasks.fetchNextPage();}}>加载更多任务</button>}
      </>}
    </>}
    {section==='tasks'&&expectedTenantId&&expectedUserId&&<CrewTaskRelationsPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} active={enabled} blocked={sending||confirming||!!entry} selection={selectedRelationTask} onFailure={onFailure} onOpenQuestions={openTaskQuestions} onOpenIssues={task=>setSelectedIssueTask({taskId:task.taskId,treeId:task.treeId})}/>}
    {expectedTenantId&&expectedUserId&&<CrewQuestionRecordPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} active={active} selection={question} onFailure={onFailure}/>}
    {expectedTenantId&&expectedUserId&&<CrewIssuesPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} active={active} selection={selectedIssueTask} onFailure={onFailure}/>}
  </section>;
}
function Metric({label,value,accent=false}:{label:string;value:number|undefined;accent?:boolean}){return <article className={`crew-metric${accent?' accent':''}`}><span>{label}</span><strong>{value??'—'}</strong></article>;}
function Empty({busy,title,text}:{busy:boolean;title:string;text:string}){return <div className="crew-empty" role={busy?'status':undefined}><span className="crew-empty-mark" aria-hidden="true">{busy?'…':'○'}</span><h2>{busy?'正在读取…':title}</h2><p>{text}</p></div>;}
