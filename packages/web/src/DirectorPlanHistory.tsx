import {useState} from 'react';
import {DirectorPlanStatement} from './DirectorPlanStatement.js';
import {DirectorPlanReview} from './DirectorPlanReview.js';
import type {captureDirectorHistory,DirectorFormalView} from './director-plan-read.js';

type HistoryPage=ReturnType<typeof captureDirectorHistory>;
type HistoryRecord=HistoryPage['items'][number];
interface Props{view:DirectorFormalView;page:HistoryPage;disabled:boolean}

/** Compare only complete, already-read versions from the same captured formal view. */
export function DirectorPlanHistory({view,page,disabled}:Props){
  const [selection,setSelection]=useState<{view:DirectorFormalView;record:HistoryRecord}|null>(null);
  const selected=selection?.view===view?selection.record:null;
  return <section className="director-plan-history" aria-label="导演正式历史正文与对照">
    <p>下方正文来自已读取的完整历史记录。对照只使用本次固定快照中的正式版本，不读取新来源或起草修订。</p>
    <ol>{page.items.map(row=><li key={row.ref.version}>
      <p>v{row.ref.version} · 写入快照 {row.snapshotRevision} · {row.changeId?`变更 ${row.changeId}`:'初始正式记录'}{row.deleted?' · 删除记录':''}</p>
      {row.value?<>
        <details><summary>阅读 v{row.ref.version} 的六项完整阐述</summary><DirectorPlanStatement plan={row.value}/></details>
        <details><summary>完整历史正文与来源</summary><pre>{JSON.stringify(row.value,null,2)}</pre></details>
        <button type="button" disabled={disabled||!view.plan} onClick={()=>{if(!disabled&&view.plan)setSelection({view,record:row});}}>将 v{row.ref.version} 与本次正式 v{view.plan?.version} 对照</button>
      </>:<p>此记录没有对象正文，不能作为阐述版本对照。</p>}
    </li>)}</ol>
    {selected?.value&&view.plan&&<section aria-label="所选导演历史版本对照">
      <p>已选历史 v{selected.ref.version}（写入快照 {selected.snapshotRevision}）→ 本次正式 v{view.plan.version} · 固定读取快照／写版本 {view.head.snapshotRevision}/{view.head.writeVersion}。</p>
      <p>翻页保留这份已选对照；明确重读正式版本后需重新选择。</p>
      <DirectorPlanReview input={{id:view.plan.id,kind:'replace',before:selected.value,after:view.plan}}/>
      <button type="button" disabled={disabled} onClick={()=>{if(!disabled)setSelection(null);}}>收起本次历史对照</button>
    </section>}
  </section>;
}
