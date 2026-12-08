import {AnchorProductionSchema,type AnchorProduction} from '@camery/ir/anchor-production';
import type {AnchorKind} from '@camery/ir/anchors';
import type {WorkbenchState} from '@camery/ir/workbench';
import type {ApiClient} from './api.js';
import {sameAnchorHead} from './anchor-native-catalog.js';
import {SceneAnchorSourcePicker} from './SceneAnchorSourcePicker.js';
import {VoiceAnchorFields,createVoiceAnchorDraft,compileVoiceAnchorDraft,type VoiceAnchorDraft} from './VoiceAnchorFields.js';

export interface AnchorProductionDraft{
  enabled:boolean;sceneId:string;sceneVersion:string;locationId:string;locationVersion:string;fromSpotId:string;toSpotId:string;axisDescription:string;lightingSentence:string;
  sizeValue:string;sizeUnit:'mm'|'cm'|'m';sizeDescription:string;anchorText:string;frameText:string;voice:VoiceAnchorDraft;
}
export function createAnchorProductionDraft(value?:AnchorProduction):AnchorProductionDraft{
  const draft:AnchorProductionDraft={enabled:!!value,sceneId:'',sceneVersion:'',locationId:'',locationVersion:'',fromSpotId:'',toSpotId:'',axisDescription:'',lightingSentence:'',sizeValue:'',sizeUnit:'cm',sizeDescription:'',anchorText:'',frameText:'',voice:createVoiceAnchorDraft(value?.kind==='voice'?value:undefined)};
  if(value?.kind==='scene')Object.assign(draft,{sceneId:value.scene.id,sceneVersion:String(value.scene.version),locationId:value.location.id,locationVersion:String(value.location.version),fromSpotId:value.axis.fromSpotId,toSpotId:value.axis.toSpotId,axisDescription:value.axis.description,lightingSentence:value.lightingSentence});
  if(value?.kind==='prop')Object.assign(draft,{sizeValue:String(value.physicalSize.value),sizeUnit:value.physicalSize.unit,sizeDescription:value.physicalSize.description});
  if(value?.kind==='style')Object.assign(draft,{anchorText:value.anchorText,frameText:value.frameText});
  return draft;
}
export function compileAnchorProductionDraft(kind:AnchorKind,draft:AnchorProductionDraft):AnchorProduction|undefined{
  if(!draft.enabled)return undefined;
  if(kind==='voice')return compileVoiceAnchorDraft(draft.voice);
  const value=kind==='set'?{kind:'scene',scene:{id:draft.sceneId,version:Number(draft.sceneVersion)},location:{id:draft.locationId,version:Number(draft.locationVersion)},axis:{fromSpotId:draft.fromSpotId,toSpotId:draft.toSpotId,description:draft.axisDescription},lightingSentence:draft.lightingSentence}:kind==='prop'?{kind:'prop',physicalSize:{value:Number(draft.sizeValue),unit:draft.sizeUnit,description:draft.sizeDescription}}:kind==='style'?{kind:'style',anchorText:draft.anchorText,frameText:draft.frameText}:null;
  return AnchorProductionSchema.parse(value);
}

interface Props{kind:AnchorKind;value:AnchorProductionDraft;onChange:(value:AnchorProductionDraft)=>void;sceneSource?:{client:ApiClient;projectId:string;head:WorkbenchState;active:boolean;blocked:boolean}|undefined}
/** Controlled text draft: incomplete fields remain editable until the existing complete-command freeze. */
export function AnchorProductionFields({kind,value,onChange,sceneSource}:Props){
  if(!['set','prop','style','voice'].includes(kind))return null;
  function field<Key extends keyof AnchorProductionDraft>(key:Key,next:AnchorProductionDraft[Key]){onChange({...value,[key]:next});}
  return <section className="anchor-production-fields"><h4>{kind==='set'?'场次轴线与光线':kind==='prop'?'道具真实尺寸':kind==='voice'?'声音档案':'分层画风'}</h4>
    <label className="anchor-native-retention-choice"><input type="checkbox" checked={value.enabled} onChange={event=>field('enabled',event.target.checked)}/><span>{value.enabled?'本候选包含以下完整结构化内容；取消勾选会明确移除当前版本的这些字段。':'明确加入结构化内容；已有文字锚点可以继续保持原样。'}</span></label>
    {value.enabled&&<>{kind==='voice'?<VoiceAnchorFields value={value.voice} onChange={next=>field('voice',next)}/>:kind==='set'?<>
      {sceneSource?<SceneAnchorSourcePicker {...sceneSource} onSelect={choice=>{if(!sameAnchorHead(sceneSource.head,choice.head))return;onChange({...value,sceneId:choice.scene.id,sceneVersion:String(choice.scene.version),locationId:choice.location.id,locationVersion:String(choice.location.version),fromSpotId:choice.fromSpotId,toSpotId:choice.toSpotId});}}/>:<p>先读取正式项目状态，再从正式场次选择地点和轴线两端。</p>}
      <p>已填来源：场次 <code>{value.sceneId||'未选择'} / v{value.sceneVersion||'未选择'}</code> · 地点 <code>{value.locationId||'未选择'} / v{value.locationVersion||'未选择'}</code>。人物站位与机位坐标将在机位图中继续编辑。</p>
      <details><summary>编辑确切 ID／版本或保留历史来源</summary><p>高级录入沿原生来源边界处理；填写内容不会补造正式记录或历史。默认仍要求当前来源，旧版本须明确保留。</p>
      <div className="anchor-production-pins"><label>场次 ID<input value={value.sceneId} maxLength={26} onChange={event=>field('sceneId',event.target.value)}/></label><label>场次版本<input type="number" min="1" step="1" value={value.sceneVersion} onChange={event=>field('sceneVersion',event.target.value)}/></label><label>地点 ID<input value={value.locationId} maxLength={26} onChange={event=>field('locationId',event.target.value)}/></label><label>地点版本<input type="number" min="1" step="1" value={value.locationVersion} onChange={event=>field('locationVersion',event.target.value)}/></label></div>
      <label>轴线起点的站位 ID<input value={value.fromSpotId} maxLength={26} onChange={event=>field('fromSpotId',event.target.value)}/></label><label>轴线终点的站位 ID<input value={value.toSpotId} maxLength={26} onChange={event=>field('toSpotId',event.target.value)}/></label>
      </details>
      <label>轴线两端与空间关系<textarea value={value.axisDescription} maxLength={1000} onChange={event=>field('axisDescription',event.target.value)}/></label><label>本场光线句<textarea value={value.lightingSentence} maxLength={1000} onChange={event=>field('lightingSentence',event.target.value)}/></label><p>光线句随根版本保存，供后续画面构图消费；中性锚点试镜保持平光。</p>
    </>:kind==='prop'?<><label>真实尺寸数值<input type="number" min="0" step="any" value={value.sizeValue} onChange={event=>field('sizeValue',event.target.value)}/></label><label>单位<select value={value.sizeUnit} onChange={event=>{const next=event.target.value;if(next==='mm'||next==='cm'||next==='m')onChange({...value,sizeUnit:next});}}><option value="mm">毫米</option><option value="cm">厘米</option><option value="m">米</option></select></label><label>测量维度与参照说明<textarea value={value.sizeDescription} maxLength={500} onChange={event=>field('sizeDescription',event.target.value)}/></label></>:<><label>锚点画风句<textarea value={value.anchorText} maxLength={4000} onChange={event=>field('anchorText',event.target.value)}/></label><label>画面画风句<textarea value={value.frameText} maxLength={4000} onChange={event=>field('frameText',event.target.value)}/></label><p>锚点句用于身份与材质参考；画面句留给镜头构图。两者分别随根版本保存。</p></>}</>}
  </section>;
}
