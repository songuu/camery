import type {TrendReviewQuestionsPage} from '@camery/ir/trend-review-questions';
import type {TrendReviewQuestionGate} from '@camery/ir/trend-review-questions';

/** The original question remains open in gate input; an answered gate has a separate actual output. */
export function TrendReviewQuestionsPanel({value,disabled,onAnswer}:{value:TrendReviewQuestionsPage;disabled:boolean;onAnswer:(gate:TrendReviewQuestionGate)=>void}){
  return <section className="trend-review-start-questions" aria-label="原审阅任务提问"><h4>原任务需要哪些决定？</h4>
    <p>以下只读原问题和实际门状态；不提交答案、不恢复任务，也不把回答当成剧本批准或预算结算。</p>
    {value.taskState==='not_configured'?<p>任务日志阅读未接入，当前提问状态未知。</p>:value.taskState==='not_found_at_read'||!value.task?<p>本次没有找到配置日志中的原任务，提问状态未知；不能据此认定它从未执行。</p>:<>
      <p>本次任务状态 {value.task.status} · 日志中记录问题 {value.total} 个；登记、任务和各步骤分别读取。</p>
      {value.total===0&&<p>本次步骤记录中没有原 Question 门，不表示任务以后不会提问。</p>}
      {value.items.map(row=><article key={row.gateKey}><header><span>{row.question.questionId}</span><strong>{row.status==='waiting'?'原门记录：等待答案':'原门记录：已收到答案'}</strong></header><p className="trend-review-start-question-prompt">{row.question.prompt}</p><h5>原始选项</h5><ol>{row.question.choices.map((choice,index)=><li key={index}><span>{String(index+1).padStart(2,'0')}</span><p>{choice}</p></li>)}</ol>{row.answer&&<div className="trend-review-start-question-answer"><h5>门中实际记录的答案</h5><p>{row.answer.answer}</p><p>回答者与通知投递状态没有另读；这不是人工批准或任务已完成的证明。</p></div>}{row.status==='waiting'&&<button type="button" disabled={disabled||value.task?.status!=='waiting'} onClick={()=>onAnswer(row)}>准备回答这个原问题</button>}<details><summary>原问题身份与摘要</summary><p>{row.gateKey} · {row.question.taskId}</p><p>{row.question.questionDigest}</p></details></article>)}
      <p>可把实际等待的问题带入回答准备，另行选择、固定后再明确提交；这里不自动发送答案。</p>
    </>}
  </section>;
}
