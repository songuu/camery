import {useMemo} from 'react';
import type {FrameGenerationCopy} from './copy-draft.js';

interface Props{value:FrameGenerationCopy;disabled:boolean;onAccept:()=>void;onClearSource:()=>void;onExport:()=>void;onDiscard:()=>void}
export function FrameGenerationCopyPane({value,disabled,onAccept,onClearSource,onExport,onDiscard}:Props){
  const {original,selected}=value;
  const before=useMemo(()=>JSON.stringify({contextRef:original.contextRef,base:original.base,baseRevisions:original.baseRevisions,source:original.body.source,form:original.body.form},null,2),[original]);
  const after=useMemo(()=>selected?JSON.stringify({head:selected.local.head,context:selected.local.context,contextRef:selected.content.contextRef,baseRevisions:selected.content.baseRevisions},null,2):'',[selected]);
  const changes=useMemo(()=>{
    if(!selected)return null;const key=(pin:{id:string;version:number})=>pin.id+'/'+pin.version,oldPins=new Set(original.baseRevisions.map(key)),newPins=new Set(selected.content.baseRevisions.map(key));
    return {removed:original.baseRevisions.filter(pin=>!newPins.has(key(pin))),added:selected.content.baseRevisions.filter(pin=>!oldPins.has(key(pin)))};
  },[original,selected]);
  return <section className="frame-generation-copy" aria-label="关键帧生成稿另建副本">
    <h3>明确选择来源，再决定带入原参数</h3>
    <p>原稿 {original.draftId} · 修订 {original.draftRevision}{original.archivedAt?' · 已归档':''} · 正文摘要 {original.bodyDigest}。原稿保留，不更新或解归档。</p>
    <details><summary>原参数、模式与完整来源 pin</summary><pre>{before}</pre></details>
    <p>旧服务器稿只保存来源 pin，没有读取旧来源全文。此处不将新来源解释为旧来源，也不复用旧编译结果。</p>
    {!selected&&<p>请在原生目录明确读取要采用的完整镜头画面上下文，再选择“以此完整上下文开始关键帧生成稿”。随后会在这里等待确认。</p>}
    {selected&&<>
      <p>原镜头 {original.body.source.shot.id} / v{original.body.source.shot.version} → 所选镜头 {selected.local.context.shot.id} / v{selected.local.context.shot.version}；原快照／写版本 {original.base.snapshotRevision}/{original.base.writeVersion} → 所选 {selected.local.head.snapshotRevision}/{selected.local.head.writeVersion}。</p>
      {original.body.source.shot.id!==selected.local.context.shot.id&&<p role="status">所选镜头身份不同。确认后，原手改、模式、尺寸和槽位会完整带入此镜头，需继续人工调整。</p>}
      <p>来源摘要{original.base.projectionDigest===selected.content.base.projectionDigest?'相同':'已改变'}；确切来源 pin 移出 {changes?.removed.length??0} 项，移入 {changes?.added.length??0} 项。相同 pin 不代表所有正文均已比较。</p>
      <details><summary>完整 pin 差异</summary><pre>{JSON.stringify(changes,null,2)}</pre></details>
      <details><summary>本次所选的完整镜头、导演、机位、图片引用与视频 pin</summary><pre>{after}</pre></details>
      <p>确认会完整保留旧参数，包括未完成输入和旧模式 pin；不会替换模式、修改画幅、丢弃手改或自动编译。所选来源可能随后变化，首次保存仍由服务器处理实际当前来源与原稿修订。</p>
      <button type="button" disabled={disabled} onClick={onAccept}>保留原参数，按此来源另建本地稿（尚不保存）</button>
      <button type="button" disabled={disabled} onClick={onClearSource}>清除本次来源选择，保留原稿重新选择</button>
    </>}
    <button type="button" disabled={disabled} onClick={onExport}>导出原修订与待确认来源选择</button>
    <button type="button" disabled={disabled} onClick={onDiscard}>明确放弃这次副本准备</button>
    <p>尚未创建服务器稿、保存键、准备单、生成关联或执行任务；导入此准备文件也不会读取接口。</p>
  </section>;
}
