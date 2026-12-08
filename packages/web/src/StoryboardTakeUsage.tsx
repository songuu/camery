import {useMemo,useState} from 'react';
import {isPlannedShotTake} from '@camery/ir/shot-take';
import {storyboardEditId} from '@camery/ir/storyboard-native-match';
import type {StoryboardEditorStage} from './storyboard-editor-draft.js';
import type {StoryboardEditableObject} from './storyboard-native-pending.js';
import {sourcePin,type StoryboardSourceRow} from './storyboard-editor-data.js';

type TakeRow=Extract<StoryboardSourceRow,{collection:'shot_takes'}>;
type Segment=Extract<StoryboardSourceRow,{collection:'segments'}>['value'];
type Shot=Extract<StoryboardSourceRow,{collection:'shots'}>['value'];
type Link={take:TakeRow['value'];local:boolean;original:TakeRow|null};
interface Props{stage:StoryboardEditorStage;canEdit:boolean;onEdit:(object:StoryboardEditableObject)=>void;onCreateTake:(shotId:string)=>void}
const PAGE_SIZE=20,statuses={candidate:'备选',adopted:'选用',rejected:'弃用'};
function usageGraph(bank:StoryboardEditorStage['bank'],queue:StoryboardEditorStage['queue']){
  const takes=new Map<string,Link>(),segments=new Map<string,{segment:Segment|null;local:boolean;removed:boolean}>(),shots=new Map<string,Shot|null>(),assets=new Map<string,Extract<StoryboardSourceRow,{collection:'assets'}>['value']>();
  for(const row of bank){if(row.collection==='shot_takes')takes.set(row.value.id,{take:row.value,local:false,original:row});else if(row.collection==='segments')segments.set(sourcePin(row.value),{segment:row.value,local:false,removed:queue.some(item=>item.edit.collection==='segments'&&item.edit.change.kind==='remove'&&storyboardEditId(item.edit)===row.value.id)});else if(row.collection==='shots')shots.set(row.value.id,row.value);else if(row.collection==='assets')assets.set(sourcePin(row.value),row.value);}
  const originalTakeCount=takes.size;
  for(const item of queue){if(item.edit.collection==='shot_takes'){if(item.edit.change.kind==='remove')takes.delete(storyboardEditId(item.edit));else if(item.proposed?.collection==='shot_takes')takes.set(item.proposed.value.id,{take:item.proposed.value,local:true,original:item.original?.collection==='shot_takes'?item.original:null});}else if(item.proposed?.collection==='segments')segments.set(sourcePin(item.proposed.value),{segment:item.proposed.value,local:true,removed:false});}
  for(const {take} of takes.values()){const pin=sourcePin(take.segment_revision_id);if(!segments.has(pin))segments.set(pin,{segment:null,local:false,removed:false});if(!shots.has(take.shot_id))shots.set(take.shot_id,null);}
  return {takes:[...takes.values()],segments,shots,assets,originalTakeCount,removedTakeCount:queue.filter(item=>item.edit.collection==='shot_takes'&&item.edit.change.kind==='remove').length,touched:new Set(queue.map(item=>storyboardEditId(item.edit)))};
}

/** A derived view of already-read declarations plus the original batch, never another stored graph. */
export function StoryboardTakeUsage({stage,canEdit,onEdit,onCreateTake}:Props){
  const graph=useMemo(()=>usageGraph(stage.bank,stage.queue),[stage.bank,stage.queue]);
  const [selection,setSelection]=useState<{mode:'segments'|'shots';key:string}>({mode:'segments',key:''}),viewKey=JSON.stringify([selection.mode,selection.key]);
  const [paging,setPaging]=useState<{graph:typeof graph|null;key:string;page:number}>({graph:null,key:'',page:0}),page=paging.graph===graph&&paging.key===viewKey?paging.page:0;
  const links=selection.key?graph.takes.filter(row=>selection.mode==='segments'?sourcePin(row.take.segment_revision_id)===selection.key:row.take.shot_id===selection.key):[];
  const selectedSegment=selection.mode==='segments'?graph.segments.get(selection.key):undefined,segment=selectedSegment?.segment,shot=selection.mode==='shots'?graph.shots.get(selection.key):undefined;
  const options=selection.mode==='segments'?[...graph.segments].map(([pin,row])=>({key:pin,label:`${row.local?'本批候选 · ':row.segment?'已读段 · ':'未读确切段 · '}${pin}`})):[...graph.shots].map(([id,row])=>({key:id,label:`${row?.display_no??'镜头'} · ${id}${row?' / v'+row.version:' · 正文未读'}`}));
  return <section className="storyboard-workspace__usage" aria-label="镜头与素材段多对多取用"><h3>同一素材段，供哪些镜头取用</h3><p>仅按已读来源及本批编辑推导。已读取用 {graph.originalTakeCount} / {stage.pages.shot_takes?.total??'总数未读'} 项；本批移除 {graph.removedTakeCount} 项。未读镜头、其他素材版本和项目外用途没有被补齐。</p>
    <div className="storyboard-workspace__actions"><label>关系方向<select value={selection.mode} onChange={event=>{const mode=event.target.value;if(mode==='segments'||mode==='shots')setSelection({mode,key:''});}}><option value="segments">素材段 → 镜头</option><option value="shots">镜头 → 素材段</option></select></label><label>{selection.mode==='segments'?'确切素材段版本':'镜头身份'}<select value={selection.key} onChange={event=>{const key=event.target.value;if(key===''||options.some(row=>row.key===key))setSelection({...selection,key});}}><option value="">明确选择</option>{selection.key&&!options.some(row=>row.key===selection.key)&&<option value={selection.key}>原查看对象已不在此范围 · {selection.key}</option>}{options.map(row=><option key={row.key} value={row.key}>{row.label}</option>)}</select></label></div>
    {selection.key&&<><p>当前范围 {links.length} 项取用，关联 {new Set(links.map(row=>row.take.shot_id)).size} 个镜头／{new Set(links.map(row=>sourcePin(row.take.segment_revision_id))).size} 个确切素材段版本。备选、选用和弃用分别保留，不将本地批次视为已采用。</p>
      {segment&&<><p className="storyboard-workspace__text">素材段 {sourcePin(segment)} · {segment.purpose}</p><p>规划总长 {segment.planned_duration} 秒，头／尾余量 {segment.handles.head}／{segment.handles.tail} 秒，优先级 {segment.priority}。{selectedSegment?.local?'本批候选，尚非正式来源。':selectedSegment?.removed?'本批拟移除原段，已有取用仍按原 pin 显示。':'保留此已读版本，不自动换成同身份新版。'}</p><button type="button" disabled={!canEdit||!!selectedSegment?.local||graph.touched.has(segment.id)} onClick={()=>onEdit({collection:'segments',value:segment})}>修订此已读素材段</button></>}
      {selection.mode==='segments'&&selectedSegment&&!segment&&<p>尚未读入此确切素材段正文，取用的原 pin 保留，没有借用新版段说明。</p>}
      {selection.mode==='shots'&&<><p className="storyboard-workspace__text">{shot?.visual_purpose??'此镜正文尚未读入'} · {selection.key}</p><button type="button" disabled={!canEdit||!shot} onClick={()=>{if(shot)onCreateTake(shot.id);}}>为此镜新建规划取用</button></>}
      <ol start={page*PAGE_SIZE+1}>{links.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(({take,local,original})=>{const target=graph.shots.get(take.shot_id),asset=take.media_asset_id?graph.assets.get(sourcePin(take.media_asset_id)):null;return <li key={take.id}><p>{statuses[take.status]} · {sourcePin(take)} · {local?'本批候选，未采用':'原已读正文'} · {isPlannedShotTake(take)?'无媒体规划':'具体素材取用'}</p><p>镜头 {take.shot_id}{target?' · '+(target.display_no??target.visual_purpose):' · 正文未读'}；素材段 {sourcePin(take.segment_revision_id)}</p>{isPlannedShotTake(take)?<p>规划成片长度 {take.planned_duration} 秒，媒体与源入／出点均为空。</p>:<p>素材 {sourcePin(take.media_asset_id)}，源入／出点 {take.source_in} → {take.source_out} 秒；{asset?'原版本声明：'+asset.status+' / '+asset.media_type:'此确切素材声明尚未读入'}。</p>}<p>镜内落点 {take.timeline_offset} 秒，速度 {take.playback_rate.numerator}/{take.playback_rate.denominator}，声音 {take.audio_policy}，可见说话者 {take.visible_speaker_id??'无'}。</p><button type="button" disabled={!canEdit||local||!original||graph.touched.has(take.id)} onClick={()=>{if(original)onEdit(original);}}>修订此已读取用</button><details><summary>完整取用声明</summary><pre>{JSON.stringify(take,null,2)}</pre></details></li>;})}</ol>
      {!links.length&&<p>本次已读范围及本批编辑中未列出取用；这不表示全项目没有用途。</p>}
      {links.length>PAGE_SIZE&&<nav aria-label="多对多取用分页"><button type="button" disabled={page===0} onClick={()=>setPaging({graph,key:viewKey,page:page-1})}>上一页取用</button><span>{page+1}/{Math.ceil(links.length/PAGE_SIZE)}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=links.length} onClick={()=>setPaging({graph,key:viewKey,page:page+1})}>下一页取用</button></nav>}
    </>}
    <p>关系面板不读接口、不改正式取用、不加载媒体；表单中的未入队输入不参与本批关系。冻结原请求后仍需人工审阅与采用。</p>
  </section>;
}
