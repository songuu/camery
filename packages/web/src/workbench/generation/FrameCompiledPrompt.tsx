import {useMemo} from 'react';
import type {ShotFramePromptResult} from '@camery/ir/shot-frame-prompt';
import type {FrameGenerationDraft} from './draft.js';
import {FrameCompilationComparison} from './FrameCompilationComparison.js';

export function FrameCompiledPrompt({value,current,disabled,onExport,onClear,onLink,canLink,original,draft,origin}:{value:ShotFramePromptResult;current:boolean;disabled:boolean;onExport:()=>void;onClear:()=>void;onLink:()=>void;canLink:boolean;original:FrameGenerationDraft;draft:FrameGenerationDraft;origin:'read'|'file'}){
  const full=useMemo(()=>JSON.stringify(value,null,2),[value]);
  return <section className="frame-compiled-prompt" aria-label="完整关键帧提示编译"><header><span>FRAME / COMPILED PROMPT</span><h3>{current?'当前条件的编译结果':'保留的原条件编译结果'}</h3></header>{!current&&<p role="status">参数或目录已改变，以下全文属于原条件；请明确重新编译，不会覆盖手改输入。</p>}
    <p>编译器 {value.compilerVersion} · 模式 {value.query.mode.id} / {value.query.mode.version} · 原快照／写版本 {value.source.snapshotRevision}/{value.source.writeVersion}</p>
    <p>{origin==='file'?'从完整本地文件恢复的原编译结果；没有读取接口，不证明当前来源、部署或执行权限。':'来自原条件的只读编译回执；仍未准备生成。'}</p>
    <p>画幅 {value.query.aspectRatio} · {value.query.resolution.width} × {value.query.resolution.height} · 明确图片引用 {value.references.length} 项</p><h4>完整编译文本</h4><pre>{value.compiled.text}</pre>
    {value.references.length>0?<ol>{value.references.map(ref=><li key={ref.id}>槽位 {ref.slot} · 原视图 {ref.view.id} / v{ref.view.version} · 原图片 {ref.asset.assetId} / v{ref.asset.assetVersion}<p>SHA {ref.asset.sha256}</p></li>)}</ol>:<p>本次明确没有图片输入，没有自动加入其他来源图片。</p>}
    {value.compiled.warnings.length>0&&<><h4>编译器提示</h4><ul>{value.compiled.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></>}
    <p>手改字段：{value.editedFields.length?'补充说明（追加）':'无'} · 原请求摘要 {value.requestDigest} · 完整结果摘要 {value.digest}</p>
    <FrameCompilationComparison original={original} current={draft}/>
    <button type="button" disabled={disabled||!current||!canLink} onClick={onLink}>以当前已保存修订固定准备关联原请求（不生成）</button><p>关联必须对应当前参数的已确认服务器稿。固定后在独立原关联区明确登记；准备与提交仍为后续步骤。</p>
    <details><summary>完整原编译条件、来源 pin 与结果</summary><pre>{full}</pre></details><button type="button" disabled={disabled} onClick={onExport}>导出原条件与完整编译结果</button><button type="button" disabled={disabled} onClick={onClear}>明确移出本地编译结果（保留参数稿）</button><p>这是只读编译结果，尚未加载图片、预留费用或创建生成准备单／任务；后续准备仍须按原来源与模式重新处理。</p>
  </section>;
}
