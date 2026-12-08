import {useEffect,useRef,useState} from 'react';
import type {TrendReviewInboxPage} from '@camery/ir/trend-review-inbox';
import type {TrendReviewAnswerPreparation} from '@camery/ir/trend-review-answer';
import type {TrendReviewAnswerConfirmation} from './trend-review-navigation.js';
import {captureTrendReviewAnswerPreparation} from './trend-review-answer-pending.js';
import {ApiError,type ApiClient} from './api.js';
import './trend-question-inbox-styles.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;answerConfirmation?:TrendReviewAnswerConfirmation;onAnswer:(value:TrendReviewAnswerPreparation)=>void;onFailure:(problem:unknown)=>void}
type Caps=Awaited<ReturnType<ApiClient['trendReviewInboxCapabilities']>>;
interface Page{value:TrendReviewInboxPage;trail:Array<string|undefined>;index:number}
interface Ticket{epoch:number;controller:AbortController}
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接原身份。',FORBIDDEN:'当前身份不能读取本项目的本人问题。',SOURCE_POLICY_MISSING:'本人登记或原任务问题阅读尚未接入。',CONFLICT:'原登记或读取条件已变化，请明确从第一页重读。',BAD_RESPONSE:'原身份、问题、摘要或分页关系不一致，旧页已清除。',INVALID_REQUEST:'当前问题读取条件无效，请明确重新读取。',INVALID_INPUT:'当前续页条件不可用，请从第一页读取。',INPUT_LIMIT:'完整原问题超过读取上限，未截断后展示。',HASH_FAILED:'完整原问题摘要暂不可用，未显示未经确认的内容。',STORAGE_FAILED:'原登记或任务暂不可读，请明确重试。'} as Record<string,string>)[code]??'本次问题尚未确认；不能据此认定没有待决任务。';}
function Raw({value}:{value:unknown}){const[open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>展开本页完整来源记录</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function isConfirmed(preparation:TrendReviewAnswerPreparation,confirmation:TrendReviewAnswerConfirmation|undefined){const receipt=confirmation?.receipt;return !!receipt&&receipt.start.receiptDigest===preparation.receipt.receiptDigest&&receipt.signal.gateKey===preparation.gate.gateKey&&receipt.signal.value.questionDigest===preparation.gate.question.questionDigest;}

export function TrendQuestionInboxPane(props:Props){
  const binding=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,serial:0});
  if(binding.current.client!==props.client||binding.current.generation!==props.generation||binding.current.projectId!==props.projectId||binding.current.tenantId!==props.expectedTenantId||binding.current.userId!==props.expectedUserId)binding.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,serial:binding.current.serial+1};
  return <InboxSession key={binding.current.serial} {...props}/>;
}
function InboxSession({client,projectId,expectedTenantId,expectedUserId,active,answerConfirmation,onAnswer,onFailure}:Props){
  const[caps,setCaps]=useState<Caps|null>(null),[page,setPage]=useState<Page|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),visible=useRef(active),failure=useRef(onFailure),answer=useRef(onAnswer),controller=useRef<AbortController|null>(null),epoch=useRef(0),busyRef=useRef(false),loaded=useRef<Page|null>(null),confirmedSequence=useRef<number|null>(null),confirmation=useRef(answerConfirmation);
  visible.current=active;failure.current=onFailure;answer.current=onAnswer;confirmation.current=answerConfirmation;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;busyRef.current=false;if(alive.current)setBusy(false);};
  const clear=()=>{loaded.current=null;setPage(null);};
  const begin=():Ticket|null=>{if(!alive.current||!visible.current||busyRef.current)return null;cancel();const abort=new AbortController();controller.current=abort;busyRef.current=true;setBusy(true);setError('');setNotice('');return {epoch:epoch.current,controller:abort};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&epoch.current===ticket.epoch&&controller.current===ticket.controller&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket)){controller.current=null;busyRef.current=false;setBusy(false);}};
  const failed=(problem:unknown)=>{clear();setError(message(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))failure.current(problem);};
  async function capabilities(){const ticket=begin();if(!ticket)return;try{const value=await client.trendReviewInboxCapabilities(projectId,ticket.controller.signal);if(!current(ticket))return;setCaps(value);if(!value.enabled)clear();}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;busyRef.current=false;epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();else if(caps===null)void capabilities();},[active]);
  useEffect(()=>{
    if(!answerConfirmation||confirmedSequence.current===answerConfirmation.sequence)return;confirmedSequence.current=answerConfirmation.sequence;
    const value=answerConfirmation.receipt,item=loaded.current?.value.item;
    if(value.start.tenantId!==expectedTenantId||value.start.projectKey!==projectId||value.start.subjectId!==expectedUserId||!busyRef.current&&(!item||!isConfirmed(item.preparation,answerConfirmation)))return;
    cancel();if(!item)clear();setNotice('原答案已确认，该问题不会再次带入回答；可继续查看其他登记或明确刷新。');
  },[answerConfirmation]);
  async function read(cursor?:string,trail:Array<string|undefined>=[undefined],index=0){
    if(!caps?.enabled)return;const ticket=begin();if(!ticket)return;clear();
    try{const value=await client.trendReviewInbox(projectId,cursor?{cursor}:{},expectedTenantId,expectedUserId,ticket.controller.signal);if(!current(ticket))return;if(value.nextCursor!==null&&trail.slice(0,index+1).includes(value.nextCursor))throw new ApiError('BAD_RESPONSE');const next={value,trail,index};loaded.current=next;setPage(next);if(value.item&&isConfirmed(value.item.preparation,confirmation.current))setNotice('该问题已有原答案确认，本页保留原读取与续页位置，可继续查看其他登记。');}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  }
  function paginate(view:Page,next:boolean){if(loaded.current!==view)return;const index=view.index+(next?1:-1),cursor=next?view.value.nextCursor??undefined:view.trail[index];if(index<0||next&&!cursor)return;void read(cursor,next?[...view.trail.slice(0,view.index+1),cursor]:view.trail,index);}
  function prepare(view:Page){if(!alive.current||!visible.current||busyRef.current||loaded.current!==view||!view.value.item||isConfirmed(view.value.item.preparation,confirmation.current))return;try{const preparation=captureTrendReviewAnswerPreparation(view.value.item.preparation);if(preparation.receipt.tenantId!==expectedTenantId||preparation.receipt.projectKey!==projectId||preparation.receipt.subjectId!==expectedUserId)throw new ApiError('BAD_RESPONSE');answer.current(preparation);}catch(problem){failed(problem);}}
  if(!active)return null;
  const item=page?.value.item,acknowledged=!!item&&isConfirmed(item.preparation,answerConfirmation);
  return <section className="trend-question-inbox" aria-label="本人趋势任务待决问题"><header><div><p>QUESTION INBOX / ORIGINAL TREND TASKS</p><h2>原任务停在哪里，需要你决定什么。</h2><span>读取本人公开创建的趋势任务。与原协作收件箱分别保留真实来源，不改任务编号或模型调用。</span></div><button type="button" disabled={busy} onClick={()=>{void capabilities();}}>刷新问题阅读能力</button></header>
    {error&&<p role="alert" className="trend-question-inbox-warning">{error}</p>}{notice&&<p role="status">{notice}</p>}{busy&&<p role="status">正在逐项读取本人登记与原问题…</p>}
    {!caps?<p>等待本人问题阅读能力。</p>:!caps.enabled?<p>本人登记或问题日志未接入，当前待决状态未知；原协作收件箱仍可单独使用。</p>:<><div className="trend-question-inbox-actions"><button type="button" disabled={busy} onClick={()=>{void read();}}>明确从第一页读取本人问题</button>{busy&&<button type="button" onClick={cancel}>停止本次读取</button>}</div>
      {page&&<><p>本次查看 {page.value.scan.visited} 个登记，找到 {page.value.scan.matched} 个等待问题。每次最多查看 20 个登记、显示 1 个完整问题；全部待办数量尚未读取。</p>
        {item&&!acknowledged?<article><p>{item.preparation.receipt.role==='development'?'趋势开发':'趋势审片'} · 原任务 {item.task.taskId}</p><h3>{item.preparation.gate.question.questionId} · 原门记录等待</h3><p className="trend-question-inbox-prompt">{item.preparation.gate.question.prompt}</p><details><summary>展开 {item.preparation.gate.question.choices.length} 个完整原选项</summary><ol>{item.preparation.gate.question.choices.map((choice,index)=><li key={index}>{choice}</li>)}</ol></details><button type="button" disabled={busy} onClick={()=>prepare(page)}>带入原问题回答，尚不提交</button><p>进入回答工作台后，明确载入、选择并固定答案，再决定是否提交。当前页面不发送信号。</p></article>:acknowledged?<p>这个原问题已有答案确认，本页是较早的等待记录，不重复带入；仍可继续查看其他登记。当前任务状态需另读。</p>:<p>本次已读登记中没有匹配的等待问题；这不表示全部任务已无待办。{page.value.nextCursor?'可继续查看后续登记。':'本次目录扫描已到末尾，可明确从第一页刷新。'}</p>}
        {page.value.scan.unavailable>0&&<p className="trend-question-inbox-warning">本次有 {page.value.scan.unavailable} 项原记录未能读取，问题状态未知，不能计为已处理。</p>}{page.value.scan.notFoundAtRead>0&&<p>本次有 {page.value.scan.notFoundAtRead} 个登记未找到原任务日志，不能据此认定从未执行。</p>}{page.value.scan.legacy>0&&<p>另有 {page.value.scan.legacy} 个旧内部登记没有公开创建证明，继续沿原归档或交付文件阅读。</p>}
        <nav aria-label="本人问题续页"><button type="button" disabled={busy||page.index===0} onClick={()=>paginate(page,false)}>上一页</button><span>第 {page.index+1} 次读取</span><button type="button" disabled={busy||page.value.nextCursor===null} onClick={()=>paginate(page,true)}>继续查看</button></nav><p>登记、任务及门分别读取，状态可变化。回答后请明确刷新；没有自动轮询、选择或提交。</p><Raw value={page.value}/>
      </>}
    </>}
  </section>;
}
