import type {ContinuityNextHeader,ContinuityNextPrevious} from '@camery/ir/continuity-next-episode';
import {ContinuityLedgerDetails} from './ContinuityLedgerDetails.js';
import type {ContinuityEvidenceReader} from './ContinuityEvidenceHistoryPane.js';
import './continuity-next-ledger.css';

interface Props{header:ContinuityNextHeader;previous:ContinuityNextPrevious['previous'];active:boolean;reader:ContinuityEvidenceReader}
export function ContinuityNextLedgerDetails({header,previous,active,reader}:Props){
  return <section className="continuity-next-ledger" aria-label="下集实际继承的完整前账"><h4>这份前账，已被本次下集读取窗口选中。</h4><p>下集 {header.nextEpisode.number} · {header.nextEpisode.title} · {header.nextEpisode.id}。本次窗口 r{header.snapshotRevision} / w{header.writeVersion}；前账来自分集 {previous.ledger.episodeId}，账本来源 r{previous.ledger.snapshotRevision}，原采用修订 r{previous.adoptedRevision}。</p><p>以下保留原前账的全部历史与状态，供明确阅读；下集剧本来源就绪条件仍未检查，没有启动模型或确认真人交接。</p>
    <details><summary>原前账身份及证明摘要</summary><dl><div><dt>原业务 scope</dt><dd>{previous.scope.tenantId} / {previous.scope.projectId}</dd></div><div><dt>原生 target</dt><dd>{previous.target.tenantId} / {previous.target.projectId}</dd></div><div><dt>原来源候选 / 采用 changeId</dt><dd>{previous.id} / {previous.changeId}</dd></div><div><dt>原 snapshot</dt><dd>{previous.snapshot.id} / v{previous.snapshot.version}</dd></div><div><dt>原前账 proof digest</dt><dd>{previous.digest}</dd></div><div><dt>原 reviewDigest</dt><dd>{previous.origin.reviewDigest}</dd></div><div><dt>原 bindingDigest</dt><dd>{previous.origin.bindingDigest}</dd></div><div><dt>下集 constraintDigest</dt><dd>{header.constraintDigest}</dd></div></dl></details>
    <ContinuityLedgerDetails ledger={previous.ledger} valueDigest={header.sections.previous.digest} sourceLabel="下集读取窗口实际选中的已采用前账" active={active} sourceReader={reader}/>
  </section>;
}
