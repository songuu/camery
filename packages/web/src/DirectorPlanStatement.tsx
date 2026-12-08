import type {DirectorPlan} from '@camery/ir/director-plan';

/** Keep the same complete creative statement visible wherever its exact adopted version is consumed. */
export function DirectorPlanStatement({plan}:{plan:DirectorPlan}){const s=plan.statement;return <dl><dt>本场目的</dt><dd className="director-plan-text">{s.purpose}</dd><dt>情绪与变化</dt><dd className="director-plan-text">{s.emotion}</dd><dt>视觉母题</dt><dd>{s.visualMotifs.length?<ol>{s.visualMotifs.map((value,index)=><li key={index} className="director-plan-text">{value}</li>)}</ol>:'未指定'}</dd><dt>观众应知道的信息</dt><dd className="director-plan-text">{s.audienceKnowledge}</dd><dt>暂时保留的信息</dt><dd className="director-plan-text">{s.withheldKnowledge??'未指定'}</dd><dt>补充说明</dt><dd className="director-plan-text">{s.notes||'无'}</dd></dl>;}
