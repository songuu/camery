import type {ContinuityLedger} from '@camery/ir';

/** Exact declared references only; names and current versions are not resolved from a later head. */
export function ContinuityCharacterStateDetails({value}:{value:ContinuityLedger['characters'][number]['value']}){
  return <><div className="continuity-ledger-prose">{value.summary}</div><dl><div><dt>原角色引用</dt><dd>{value.characterId}</dd></div><div><dt>原造型引用</dt><dd>{value.appearance?`${value.appearance.id} / v${value.appearance.version}`:'null · 原记录未指定'}</dd></div><div><dt>原站位及场地引用</dt><dd>{value.spot?`${value.spot.id} · location ${value.spot.location.id} / v${value.spot.location.version}`:'null · 原记录未指定'}</dd></div></dl><h5>原持物引用 · {value.holding.length} 项</h5>{value.holding.length?<ul>{value.holding.map((ref,position)=><li key={position}>{ref.id} / v{ref.version}</li>)}</ul>:<p>原持物数组为空。</p>}</>;
}
