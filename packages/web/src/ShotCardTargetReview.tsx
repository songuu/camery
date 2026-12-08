import {useMemo} from 'react';
import {shotCardIdentity,shotCardReference,ShotCardSelectionSchema,shotCardSelectionFields} from '@camery/ir/shot-card-selection';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {ShotCardTargetStage} from './shot-card-target-draft.js';

const labels={added:'新增',removed:'移除',changed:'调整',kept:'保留'};
function changeRows(stage:ShotCardTargetStage){
  const before=stage.context.shot.method_card_selections??[],after=stage.selections;
  const originals=new Map(before.map((value,index)=>[shotCardIdentity(value),{value,index}])),next=new Map(after.map((value,index)=>[shotCardIdentity(value),{value,index}]));
  const identities=[...next.keys(),...[...originals.keys()].filter(id=>!next.has(id))];
  return identities.map(id=>{
    const old=originals.get(id),current=next.get(id),sourceChanged=!!old&&!!current&&(!jsonEqual(old.value.pack,current.value.pack)||!jsonEqual(old.value.card,current.value.card)),reasonChanged=!!old&&!!current&&old.value.reason!==current.value.reason,orderChanged=!!old&&!!current&&old.index!==current.index;
    const kind=!old?'added':!current?'removed':sourceChanged||reasonChanged||orderChanged?'changed':'kept';
    return {id,old,current,sourceChanged,reasonChanged,orderChanged,kind:kind as keyof typeof labels};
  });
}

/** A local before/after view. The server candidate still supplies the authoritative complete Shot difference. */
export function ShotCardTargetReview({stage}:{stage:ShotCardTargetStage}){
  const rows=useMemo(()=>changeRows(stage),[stage.context.shot,stage.selections]);
  const complete=stage.selections.every(row=>ShotCardSelectionSchema.shape.reason.safeParse(row.reason).success);
  const fields=useMemo(()=>complete?shotCardSelectionFields(stage.context.shot,stage.selections):null,[stage.context.shot,stage.selections,complete]);
  return <section className="shot-card-target__review" aria-label="本地镜头卡选择变化"><h4>固定前，逐项看清这次选择</h4><p>新增 {rows.filter(row=>row.kind==='added').length} · 移除 {rows.filter(row=>row.kind==='removed').length} · 调整 {rows.filter(row=>row.kind==='changed').length} · 保留 {rows.filter(row=>row.kind==='kept').length}。顺序按本地挂接稿排列，已移除项列在末尾。</p>
    {!rows.length&&<p>原镜头与本地挂接稿均没有结构化卡片，未产生选择变化。</p>}
    <ol>{rows.map(row=>{const before=row.old?.value,after=row.current?.value;return <li key={row.id}><p><strong>{labels[row.kind]} · {(after??before)!.card.title}</strong> · {row.id}</p>{row.sourceChanged&&<p>包版本／摘要或完整卡文发生变化，原卡与本地选择分别保留。</p>}{row.reasonChanged&&<p>采用理由已修改。</p>}{row.orderChanged&&<p>列表位置 {row.old!.index+1} → {row.current!.index+1}。</p>}
      <div className="shot-card-target__comparison"><div><h5>原已读镜头选择</h5>{before?<><p className="shot-card-target__pin">{shotCardReference(before)}</p><p className="shot-card-target__reason">{before.reason}</p></>:<p>原镜头未挂接此卡。</p>}</div><div><h5>本地挂接稿</h5>{after?<><p className="shot-card-target__pin">{shotCardReference(after)}</p><p className="shot-card-target__reason">{after.reason.trim()?after.reason:'理由尚未完成'}</p>{!ShotCardSelectionSchema.shape.reason.safeParse(after.reason).success&&<p>固定原请求前需补齐合法采用理由。</p>}</>:<p>本地稿已移除此卡。</p>}</div></div>
      <details><summary>完整原卡与本地卡（含顺序和理由）</summary><pre>{JSON.stringify({before:row.old??null,localAfter:row.current??null},null,2)}</pre></details>
    </li>;})}</ol>
    {fields?<details><summary>将提交的方法字段与保留引用</summary><pre>{JSON.stringify({original:{method_card_refs:stage.context.shot.method_card_refs??null,method_card_selections:stage.context.shot.method_card_selections??null},localAfter:fields},null,2)}</pre></details>:<p>未完成理由原样保留，补齐后再展示待提交的方法字段。</p>}
    <p>本地对照不读取新来源，不证明已安装版本可用，也没有固定或准备请求。其他摄影、动作、布局与素材字段沿原镜头保留；正式候选仍须完整差异审阅与人工采用。</p>
  </section>;
}
