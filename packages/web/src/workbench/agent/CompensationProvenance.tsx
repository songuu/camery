import type {SharedCandidateDetail} from '@camery/ir/shared-candidates';
import './agent-change-preview.css';

/** Actual immutable candidate provenance; native before/after values remain in the ordinary complete evidence reader. */
export function WorkbenchCompensationProvenance({detail}:{detail:SharedCandidateDetail}){
  const origin=detail.compensation;if(!origin||detail.authorKind!=='user')return null;
  return <section className="workbench-agent-change-preview" aria-label="条件补偿候选来源">
    <header><span>CONDITIONAL COMPENSATION / PROPOSAL</span><h3>按原条件补偿选定字段</h3></header>
    <p>原采用变更 <code>{origin.originalChangeId}</code> · 本次补偿候选 <code>{detail.candidateId}</code> · 固定选择 {origin.itemIds.length} 项。</p>
    <p>请阅读下方实际原生差异，再作人工决定。采用时会重读原历史、当前对象及锁；用户后改或对象版本变化需要重新处理条件。</p>
    <p>任务、费用、素材归档和外部同步不参与这份逆向改动。已采用状态属于本次读取，不表示正文仍是最新正式值。</p>
    <details><summary>完整原补偿条件出处</summary><pre>{JSON.stringify({authorId:detail.authorId,authorKey:detail.authorKey,compensation:origin},null,2)}</pre></details>
  </section>;
}
