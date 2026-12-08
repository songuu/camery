import {useMemo,useState} from 'react';
import {BlockingPlanError,type BlockingLayout} from '@camery/ir/blocking-plan';
import type {BlockingContext} from '@camery/ir/blocking-context';
import {createDraftCameraReferencePreview} from '@camery/ir/blocking-references';
import './blocking-camera-reference-preview.css';

interface Props{layout:BlockingLayout|null;context:BlockingContext;visible:boolean;sourceAccepted:boolean;unappliedCoordinates:boolean}
const PAGE_SIZE=20;
const directions={forward:'正打',reverse:'反打',wide:'全景'};
export const blockingOrientationReasons={explicit_wide:'明确选择全景',axis_heading:'朝向与轴线一致',oblique_heading:'斜向机位，暂不归为正反打',axis_midpoint:'机位在轴线中点附近，需明确调整',position_heading_disagree:'机位所在端与朝向不一致'};
const viewReasons={root_version_changed:'场景根版本已变化',orientation_not_declared:'没有方向声明',different_orientation:'与当前粗粒度方向不符',no_image_reference:'没有图片引用',image_declaration_unavailable:'图片类型、版本、状态或摘要声明不匹配',matching_declared_view:'同来源及方向的图片声明匹配'};

/** Live feedback consumes committed geometry and the retained catalogue, never unfinished text or image bytes. */
export function BlockingCameraReferencePreview({layout,context,visible,sourceAccepted,unappliedCoordinates}:Props){
  const [cameraId,setCameraId]=useState(''),camera=layout?.cameras.find(row=>row.id===cameraId);
  const source=useMemo(()=>{
    if(!visible||!sourceAccepted)return null;
    try{return {preview:createDraftCameraReferencePreview(context)};}catch{return {error:'原完整场景来源尚不能用于方向预览，原布局保留。'};}
  },[context,visible,sourceAccepted]);
  const axis=layout?.axis;
  const result=useMemo(()=>{
    if(!source||!('preview' in source)||!source.preview||!axis||!camera)return null;
    try{return {value:source.preview(axis,camera)};}catch(problem){return {error:problem instanceof BlockingPlanError?'当前轴线或所选机位尚不完整，请分开轴线端点、机位与注视点后继续查看。':'本次方向反馈未完成，原布局与来源保留。'};}
  },[source,axis,camera]);
  const value=result&&'value' in result?result.value:null;
  const [paging,setPaging]=useState<{value:typeof value;page:number}>({value:null,page:0}),page=paging.value===value?paging.page:0;
  return <section className="blocking-camera-reference-preview" aria-label="本地机位朝向与场景参考反馈"><header><span>CAMERA → SCENE REFERENCE</span><h4>调整机位时，查看原场景参考</h4></header>
    <p>按当前已应用坐标与固定场景根 {context.sceneRoot.id} / v{context.sceneRoot.version} 计算。方向只表示声明意图，不代表焦距、实际取景范围或越轴验收。</p>
    <label>查看机位<select value={cameraId} disabled={!visible||!layout?.cameras.length} onChange={event=>{const id=event.target.value;if(id===''||layout?.cameras.some(row=>row.id===id))setCameraId(id);}}><option value="">明确选择一个机位</option>{cameraId&&!camera&&<option value={cameraId}>原查看机位已移除 · {cameraId}</option>}{layout?.cameras.map(row=><option key={row.id} value={row.id}>{row.label} · {row.id}</option>)}</select></label>
    {unappliedCoordinates&&<p>坐标面板中尚未应用的输入没有进入这份反馈，原输入仍保留。</p>}
    {!sourceAccepted?<p>原布局来源已变化，先明确保留原布局并按本次来源开始修订，再查看匹配反馈。</p>:source&&'error' in source?<p>{source.error}</p>:!camera?<p>{cameraId?'当前布局已无原查看机位，没有自动换选其他机位。':'选择机位后，拖动位置或注视点即可更新此处的方向与匹配声明。'}</p>:result&&'error' in result?<p>{result.error}</p>:null}
    {value&&camera&&<><p>{camera.label} · {value.orientation?directions[value.orientation]:'方向未判定'} · {blockingOrientationReasons[value.reason]}</p><p>{value.selection==='single_suggestion'?'一项图片声明匹配':value.selection==='multiple_candidates'?`${value.candidates.length} 项声明匹配，正式取用时需人工选择`:'没有匹配图片声明'}。</p>
      {value.candidates.length>0&&<details open={value.candidates.length===1}><summary>匹配声明 · {value.candidates.length} 项</summary><ul>{value.candidates.map(row=><li key={row.view.id}><span className="blocking-reference-text">{row.label}</span> · {row.view.id} / v{row.view.version} · 图片 {row.asset?.assetId} / v{row.asset?.assetVersion}</li>)}</ul></details>}
      <details><summary>全部视图与未选原因 · {value.views.length} 项</summary><p>完整目录 {value.views.length} 项，本页 {value.views.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).length} 项；未省略不匹配的原视图。</p><ol start={page*PAGE_SIZE+1}>{value.views.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(row=><li key={row.view.id} data-eligible={row.eligible}><p><span className="blocking-reference-text">{row.label}</span> · {row.view.id} / v{row.view.version}</p><p>{row.orientation?directions[row.orientation]:'方向未声明'} · {viewReasons[row.reason]}</p>{row.asset&&<p>资产声明 {row.asset.assetId} / v{row.asset.assetVersion} · {row.asset.mediaType} · {row.asset.sha256}</p>}</li>)}</ol>
        {value.views.length>PAGE_SIZE&&<nav aria-label="机位场景参考声明分页"><button type="button" disabled={page===0} onClick={()=>setPaging({value,page:page-1})}>上一页视图</button><span>{page+1}/{Math.ceil(value.views.length/PAGE_SIZE)}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=value.views.length} onClick={()=>setPaging({value,page:page+1})}>下一页视图</button></nav>}
      </details>
    </>}
    <p>这是本地编辑反馈，图片未加载，正式镜头参考尚未改变。冻结／准备／人工采用仍分别进行，正式镜头取用继续沿已采用布局的原入口。</p>
  </section>;
}
