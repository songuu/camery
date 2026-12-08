import type {SharedCandidateDetail} from '@camery/ir/shared-candidates';
import './agent-change-preview.css';

const statuses:Record<SharedCandidateDetail['status'],string>={prepared:'原意图待完成',candidate:'待人工决定',adopted:'原候选已采用',rejected:'原候选已拒绝',conflicted:'原候选冲突',unchanged:'未产生变更'};
/** Task provenance from the actual owner detail. The ordinary complete evidence reader below still supplies every edit. */
export function WorkbenchAgentChangePreview({detail}:{detail:SharedCandidateDetail}){
  const origin=detail.workbenchAgent;if(detail.authorKind!=='agent_run'||!origin)return null;
  return <section className="workbench-agent-change-preview" aria-label="工作台助手提议来源">
    <header><span>WORKBENCH AGENT / PROPOSAL</span><h3>助手提出改动，由人决定采用</h3></header>
    <p>任务 {origin.taskId} · 原候选 {detail.candidateId} · {statuses[detail.status]}。</p>
    <dl><div><dt>原 Agent 执行</dt><dd>{origin.agentRunKey}</dd></div><div><dt>原提议作者</dt><dd>{detail.authorId}</dd></div><div><dt>提议基线</dt><dd>{detail.baseRevision}/{detail.baseWriteVersion??'未提供'}</dd></div><div><dt>本次候选读取版本</dt><dd>{detail.snapshotRevision}/{detail.writeVersion}</dd></div></dl>
    <p>请在下方“正文差异”中读取实际原生对象的完整前后值，再发起人工决定。这里展示原任务来源，不把模型摘要当成实际改动，也不因打开本页采用内容。</p>
    <p>原候选状态属于本次读取；已采用不表示其正文仍是最新正式版本。</p>
    <details><summary>完整原任务与预览出处</summary><pre>{JSON.stringify({authorKind:detail.authorKind,authorId:detail.authorId,authorKey:detail.authorKey,workbenchAgent:origin},null,2)}</pre></details>
  </section>;
}
