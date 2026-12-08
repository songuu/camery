import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {CrewQuestion} from '@camery/ir/crew';
import {CrewQuestionRecordValueSchema,CrewQuestionAnswerValueSchema,type CrewQuestionRecordHeader,type CrewQuestionRecordValueQuery} from '@camery/ir/crew-question';
import {ApiError,type ApiClient} from './api.js';
import {readCrewQuestionRecordValue} from './crew-question-record-download.js';
import './crew-question-record-styles.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;selection:Pick<CrewQuestion,'taskId'|'questionId'|'questionDigest'>|null;onFailure:(problem:unknown)=>void}
type Capabilities=Awaited<ReturnType<ApiClient['crewQuestionRecordCapabilities']>>;
type RecordValue=ReturnType<typeof CrewQuestionRecordValueSchema.parse>;
type AnswerValue=ReturnType<typeof CrewQuestionAnswerValueSchema.parse>;
type Section='record'|'answer';
interface Loaded<T>{header:CrewQuestionRecordHeader;blob:Blob;value:T}
interface Ticket{epoch:number;key:string|null;controller:AbortController}
function Rows({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){return <dl className="crew-question-record-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;}
function FullJson({value,label}:{value:unknown;label:string}){const [open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label}</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function CompleteAnswer({answer}:{answer:AnswerValue}){return <div className="crew-question-record-answer"><p>原回答人 · <code>{answer.actorId}</code></p>{typeof answer.value==='string'?<div className="crew-question-record-text">{answer.value}</div>:<pre>{JSON.stringify(answer.value,null,2)}</pre>}<small>以上为已读取的原回答值；保留原来的文字或 JSON 类型。</small></div>;}
function problemText(problem:unknown):string{const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接。',FORBIDDEN:'当前身份没有读取此问题原记录的权限。',CONFLICT:'原问题记录已变化，旧记录与完整值已失效，请明确重读。',BAD_RESPONSE:'原问题、身份、版本或完整内容校验不一致，请明确重读。',NOT_FOUND:'这个原问题记录未提供，不能从摘要补出完整记录。',UNAVAILABLE:'问题原记录阅读尚未接入。',STORAGE_FAILED:'原问题记录暂不可用，请稍后明确重试。',INVALID_REQUEST:'所选问题的读取地址不完整，请重新选择真实问题。',INPUT_LIMIT:'完整原记录超过读取预算，没有显示截断内容冒充全文。',HASH_FAILED:'无法完成完整内容校验；本次没有显示或导出未核实的内容。',NETWORK_FAILED:'读取连接中断，可以明确重试；没有提交回答。',TIMEOUT:'读取响应超时，可以明确重试；没有提交回答。'} as Record<string,string>)[code]??'暂时无法可靠读取原问题记录，请明确重试。';}

export function CrewQuestionRecordPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  return <QuestionRecordSession key={scope.current.key} {...props}/>;
}
function QuestionRecordSession({client,projectId,expectedTenantId,expectedUserId,active,selection,onFailure}:Props){
  const key=selection?JSON.stringify([expectedTenantId,expectedUserId,projectId,selection.taskId,selection.questionId,selection.questionDigest]):null;
  const [caps,setCaps]=useState<Capabilities|null>(null),[stored,setStored]=useState<{key:string;value:CrewQuestionRecordHeader}|null>(null),[record,setRecord]=useState<Loaded<RecordValue>|null>(null),[answer,setAnswer]=useState<Loaded<AnswerValue>|null>(null),[busy,setBusy]=useState(false),[stale,setStale]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(active),selectedKey=useRef(key),failure=useRef(onFailure),controller=useRef<AbortController|null>(null),epoch=useRef(0),urls=useRef(new Set<string>());
  visible.current=active;selectedKey.current=key;failure.current=onFailure;
  // Gate during render as well as cancelling in the effect: a new selection must never flash the old record.
  const header=stored?.key===key?stored.value:null,fullRecord=record?.header===header?record:null,fullAnswer=answer?.header===header?answer:null;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  const begin=():Ticket|null=>{if(!alive.current||!visible.current)return null;cancel();const abort=new AbortController();controller.current=abort;setBusy(true);return {epoch:epoch.current,key:selectedKey.current,controller:abort};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&epoch.current===ticket.epoch&&selectedKey.current===ticket.key&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket))setBusy(false);};
  const clearValues=()=>{setStored(null);setRecord(null);setAnswer(null);};
  const failed=(problem:unknown)=>{if(problem instanceof ApiError&&['CONFLICT','BAD_RESPONSE'].includes(problem.code)){clearValues();setStale(true);}setError(problemText(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))failure.current(problem);};
  const capabilities=async():Promise<void>=>{const ticket=begin();if(!ticket)return;setError('');try{const value=await client.crewQuestionRecordCapabilities(projectId,ticket.controller.signal);if(current(ticket)){setCaps(value);if(!value.enabled)clearValues();}}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();};},[]);
  useEffect(()=>{cancel();clearValues();setStale(false);setError('');},[key]);
  useEffect(()=>{if(!active)cancel();else if(caps===null)void capabilities();},[active,key]);
  const readHeader=async():Promise<void>=>{
    if(!caps?.enabled||!selection||!key)return;const captured=key,query={taskId:selection.taskId,questionId:selection.questionId,expectedQuestionDigest:selection.questionDigest},ticket=begin();if(!ticket)return;clearValues();setError('');
    try{const value=await client.crewQuestionRecordHeader(projectId,query,expectedTenantId,expectedUserId,ticket.controller.signal);if(current(ticket)){setStored({key:captured,value});setStale(false);}}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const readValue=async(section:Section):Promise<void>=>{
    const captured=header;if(!captured||stale||section==='answer'&&!captured.answer)return;const reference=section==='record'?captured.record:captured.answer!.record,ticket=begin();if(!ticket)return;setError('');
    const query:CrewQuestionRecordValueQuery={taskId:captured.taskId,questionId:captured.questionId,expectedQuestionDigest:captured.questionDigest,expectedRecordDigest:captured.recordDigest,section,expectedDigest:reference.digest};
    try{
      const result=await readCrewQuestionRecordValue(client,projectId,expectedTenantId,expectedUserId,query,reference,ticket.controller.signal,()=>current(ticket));if(!current(ticket))return;
      if(section==='record'){
        const parsed=CrewQuestionRecordValueSchema.safeParse(result.value);if(!parsed.success)throw new ApiError('BAD_RESPONSE');const value=parsed.data;
        if(value.scope.tenantId!==expectedTenantId||value.scope.projectId!==projectId||value.taskId!==captured.taskId||value.questionId!==captured.questionId||value.questionDigest!==captured.questionDigest||value.status!==captured.status||value.choices.length!==captured.choiceCount||value.objectIds.length!==captured.objectCount||(value.answer?.actorId??null)!==(captured.answer?.actorId??null))throw new ApiError('BAD_RESPONSE');
        setRecord({header:captured,blob:result.blob,value});
      }else{
        const parsed=CrewQuestionAnswerValueSchema.safeParse(result.value);if(!parsed.success||parsed.data.actorId!==captured.answer?.actorId)throw new ApiError('BAD_RESPONSE');setAnswer({header:captured,blob:result.blob,value:parsed.data});
      }
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const download=(section:Section)=>{
    const loaded=section==='record'?fullRecord:fullAnswer;if(!active||busy||!header||!loaded||stale)return;let url:string|undefined;try{url=URL.createObjectURL(loaded.blob);urls.current.add(url);const link=document.createElement('a');link.href=url;link.download=`question-${header.questionId}-${section}-${header.recordDigest.slice(0,12)}.json`;link.click();const saved=url;setTimeout(()=>{URL.revokeObjectURL(saved);urls.current.delete(saved);},1000);}catch{if(url){URL.revokeObjectURL(url);urls.current.delete(url);}setError('无法导出已读取的完整文件，请明确重试。');}
  };
  return <section className="crew-question-record-pane" aria-label="问题原记录与完整回答"><header className="crew-question-record-heading"><div><p>QUESTION / ORIGINAL RECORD</p><h2>把问题与回答，按原样读完。</h2><span>与上方摘要及回答操作并列；这里仅阅读原记录，不保存回答或继续任务。</span></div><button type="button" disabled={!active||busy} onClick={()=>{void capabilities();}}>刷新原记录阅读能力</button></header>
    {error&&<p className="crew-question-record-error" role="alert">{error}</p>}{stale&&<p className="crew-question-record-warning">旧记录已失效，请明确重读；不会用列表摘要补出完整问题或回答。</p>}
    {!caps?<p className="crew-question-record-empty" role={busy?'status':undefined}>{busy?'正在读取原记录阅读能力…':'等待原记录阅读能力。'}</p>:!caps.enabled?<div className="crew-question-record-empty"><h3>原问题记录阅读待接入</h3><p>此状态不代表问题没有回答；上方原回答流程保持独立。</p></div>:<>
      <div className="crew-question-record-actions"><button type="button" disabled={!active||busy||!selection} onClick={()=>{void readHeader();}}>明确读取所选问题原记录头</button><button type="button" disabled={!active||busy||!stored} onClick={()=>{cancel();clearValues();setStale(false);setError('');}}>清空只读内容</button><span>不轮询；列表状态更新不会自动读取全文。</span></div>
      {!selection?<div className="crew-question-record-empty"><h3>先在收件箱选择真实问题</h3><p>待回答、已回答或原提交结果未确认的问题，都沿各自原问题地址读取。清空本区不影响回答草稿。</p></div>:header?<><Rows rows={[
        ['租户 / 业务项目 / 当前身份',`${header.tenantId} / ${header.projectKey} / ${header.subjectId}`],['原问题 ID',<code>{header.questionId}</code>],['剧组逻辑 taskId',<code>{header.taskId}</code>],['原物理 Durable taskId',header.task.durableTaskId?<code>{header.task.durableTaskId}</code>:'未记录'],['任务树',header.task.treeId],['完整 Agent pin',<>{header.task.agent.id} / {header.task.agent.version}<br/><code>{header.task.agent.digest}</code></>],['读取时任务状态',header.task.status],['读取时问题状态',header.status],['读取时通知状态',header.capturedDelivery],['原 questionDigest',<code>{header.questionDigest}</code>],['原 recordDigest',<code>{header.recordDigest}</code>],['原选项 / 对象数量',`${header.choiceCount} / ${header.objectCount}`],
      ]}/><p className="crew-question-record-warning">这里是本次读取捕获的记录。通知状态 {header.capturedDelivery} 不代表任务已经恢复或执行完成；逻辑任务与物理任务 ID 分别保留，不自动关联旧记录。</p>
        <section className="crew-question-record-excerpt"><h3>问题摘要</h3><div className="crew-question-record-text">{header.promptExcerpt}</div><p>{header.promptTruncated?'原问题较长，这里最多显示 2000 字符摘要；完整记录需单独读取。':'原记录头的摘要；原选项、对象及回答仍需单独读取。'}</p></section>
        <section className="crew-question-record-full"><header><h3>完整原问题记录</h3><span>{header.record.byteLength} bytes · {header.record.encoding}</span></header><div className="crew-question-record-actions"><button type="button" disabled={!active||busy||stale} onClick={()=>{void readValue('record');}}>明确读取完整原记录</button><button type="button" disabled={!active||busy||stale||!fullRecord} onClick={()=>download('record')}>导出已读取的完整原记录</button></div>{fullRecord?<><h4>完整原问题</h4><div className="crew-question-record-text">{fullRecord.value.prompt}</div><h4>原选项 · {fullRecord.value.choices.length}</h4>{fullRecord.value.choices.length?<ol className="crew-question-record-choices">{fullRecord.value.choices.map((choice,index)=><li key={index}>{choice}</li>)}</ol>:<p className="crew-question-record-caption">原记录未列出选项。</p>}<FullJson value={fullRecord.value.objectIds} label={`全部原对象 ID · ${fullRecord.value.objectIds.length}`}/><FullJson value={fullRecord.value} label="完整原记录 JSON（含原回答，如有）"/></>:<p className="crew-question-record-caption">完整原记录尚未读取；摘要不代替全文、选项、对象与原回答。</p>}</section>
        <section className="crew-question-record-full"><header><h3>完整原回答</h3><span>{header.answer?`${header.answer.record.byteLength} bytes · ${header.answer.record.encoding}`:'本次捕获记录没有已保存回答'}</span></header>{header.answer?<><Rows rows={[["原回答人",header.answer.actorId],["原回答 digest",<code>{header.answer.record.digest}</code>]]}/><div className="crew-question-record-actions"><button type="button" disabled={!active||busy||stale} onClick={()=>{void readValue('answer');}}>明确读取完整原回答</button><button type="button" disabled={!active||busy||stale||!fullAnswer} onClick={()=>download('answer')}>导出已读取的完整原回答</button></div>{fullAnswer?<><CompleteAnswer answer={fullAnswer.value}/><FullJson value={fullAnswer.value} label="完整原回答 JSON"/></>:<p className="crew-question-record-caption">完整回答尚未读取；上方列表中的回答摘要不代表这里已经加载全文。</p>}</>:<p className="crew-question-record-caption">本次读取的原记录尚无回答；不据此推断之后没有新回答。</p>}</section><FullJson value={header} label="原记录头与完整引用元信息"/>
      </>:<div className="crew-question-record-empty"><h3>已选中真实问题，尚未读取原记录</h3><p>明确读取后展示捕获状态；完整原记录和完整回答仍分别按需读取。</p></div>}
    </>}
  </section>;
}
