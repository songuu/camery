import {useRef,useState} from 'react';
import type {AnchorNativeEditCommand} from '@camery/ir/anchor-native-prepare';
import type {AnchorNativeEditPreparation} from '@camery/ir/anchor-native-http';
import {anchorSourceKey,type AnchorSourcePin} from '@camery/ir/anchor-native-retention';
import type {WorkbenchState} from '@camery/ir/workbench';
import type {NativeAnchor,NativeView,NativeBinding,AnchorCatalogRow} from './anchor-native-catalog.js';
import {newAnchorId} from './anchor-library-file.js';
import {SceneViewOrientationSchema,type SceneViewOrientation} from '@camery/ir/anchor-production';
import {AnchorProductionFields,createAnchorProductionDraft,compileAnchorProductionDraft} from './AnchorProductionFields.js';
import type {ApiClient} from './api.js';

export type AnchorNativeEditorSource=
  |{kind:'revise_anchor';head:WorkbenchState;root:NativeAnchor}
  |{kind:'create_view';head:WorkbenchState;root:NativeAnchor}
  |{kind:'revise_view';head:WorkbenchState;view:NativeView}
  |{kind:'binding';head:WorkbenchState;target:NativeBinding['target'];binding:NativeBinding|null};
interface Props{client:ApiClient;projectId:string;active:boolean;source:AnchorNativeEditorSource;selected:AnchorCatalogRow|null;blocked:boolean;onChange:()=>void;onFreeze:(create:()=>AnchorNativeEditPreparation,getRevision:()=>number)=>void;onClose:()=>void}
const names={revise_anchor:'修订根锚点',create_view:'从根版本建立派生视图',revise_view:'修订派生视图',binding:'编辑正式取用'};
export function AnchorNativeEditor({client,projectId,active,source,selected,blocked,onChange,onFreeze,onClose}:Props){
  const initial=source.kind==='revise_anchor'?source.root:source.kind==='revise_view'?source.view:null;
  const [label,setLabel]=useState(initial?.label??''),[text,setText]=useState(source.kind==='revise_anchor'?source.root.description:source.kind==='revise_view'?source.view.view:'');
  const [asset,setAsset]=useState(initial?.asset??null),[root,setRoot]=useState(source.kind==='revise_view'?source.view.root:source.kind==='create_view'?{kind:'anchor' as const,id:source.root.id,version:source.root.version}:null);
  const [target,setTarget]=useState(source.kind==='binding'?source.target:null),[refs,setRefs]=useState(source.kind==='binding'?[...(source.binding?.references??[])]:[]);
  const [production,setProduction]=useState(()=>createAnchorProductionDraft(source.kind==='revise_anchor'?source.root.production:undefined));
  const [sceneOrientation,setSceneOrientation]=useState<SceneViewOrientation|undefined>(source.kind==='revise_view'?source.view.sceneOrientation:undefined);
  const [voiceEmotion,setVoiceEmotion]=useState(source.kind==='revise_view'?source.view.voiceEmotion??'':'');
  const [notice,setNotice]=useState(''),[retainedKeys,setRetainedKeys]=useState<string[]>([]),[retentionReason,setRetentionReason]=useState('');const revision=useRef(0);
  function changed(clearRetained=false){revision.current++;onChange();setNotice('');if(clearRetained)setRetainedKeys([]);}
  const choices=new Map<string,AnchorSourcePin>();
  const offer=(pin:AnchorSourcePin)=>choices.set(anchorSourceKey(pin),pin);
  if(asset&&source.kind!=='create_view')offer({collection:'assets',id:asset.assetId,version:asset.assetVersion});
  if(root)offer({collection:'anchors',id:root.id,version:root.version});
  if(source.kind==='revise_anchor'){
    try{
      const content=compileAnchorProductionDraft(source.root.kind,production);
      if(content?.kind==='scene'){offer({collection:'scenes',...content.scene});offer({collection:'locations',...content.location});}
      if(content?.kind==='voice'){
        if(content.character)offer({collection:'characters',...content.character});
        if(content.source.kind==='cloned'){const ref=content.source.referenceAudio;offer({collection:'assets',id:ref.assetId,version:ref.assetVersion});}
      }
    }catch{/* Incomplete drafts remain editable; the full command cannot freeze until all fields are present. */}
  }
  if(target)offer({collection:target.kind==='panel'?'panels':'shots',id:target.id,version:target.version});
  for(const ref of refs)offer({collection:ref.kind==='anchor'?'anchors':'anchor_views',id:ref.id,version:ref.version});
  const selectedRetentions=[...choices].filter(([key])=>retainedKeys.includes(key)).map(([,pin])=>({pin,reason:retentionReason.trim()}));
  function freeze(){
    const selectedRoot=root,selectedTarget=target,selectedRefs=[...refs];
    const edit=():AnchorNativeEditCommand=>{
      if(source.kind==='revise_anchor'){
        const content=compileAnchorProductionDraft(source.root.kind,production);
        return {kind:'revise_anchor',id:source.root.id,expectedVersion:source.root.version,value:{kind:source.root.kind,label,description:text,asset,...(content?{production:content}:{})}};
      }
      if(source.kind==='create_view'){
        if(!selectedRoot)throw new Error('Root view source is missing');
        return {kind:'create_view',value:{id:newAnchorId(),label,root:selectedRoot,view:text,asset:null,...(sceneOrientation?{sceneOrientation}:{}),...(voiceEmotion?{voiceEmotion}:{})}};
      }
      if(source.kind==='revise_view'){
        if(!selectedRoot)throw new Error('Root view source is missing');
        return {kind:'revise_view',id:source.view.id,expectedVersion:source.view.version,value:{label,root:selectedRoot,view:text,asset,...(sceneOrientation?{sceneOrientation}:{}),...(voiceEmotion?{voiceEmotion}:{})}};
      }
      if(!selectedTarget)throw new Error('Native binding target is missing');
      return {kind:'bind_materials',expectedVersion:source.binding?.version??null,value:{id:source.binding?.id??newAnchorId(),target:selectedTarget,references:selectedRefs}};
    };
    onFreeze(()=>({edit:edit(),...(selectedRetentions.length?{retainedSources:selectedRetentions}:{})}),()=>revision.current);
  }
  const material=selected?.collection==='anchors'?{kind:'anchor' as const,id:selected.value.id,version:selected.value.version}:selected?.collection==='anchor_views'?{kind:'derived_view' as const,id:selected.value.id,version:selected.value.version}:null;
  const sameMaterial=material?refs.some(ref=>ref.kind===material.kind&&ref.id===material.id):false;
  function addMaterial(){
    if(!material)return;changed(true);let inserted=false;
    setRefs(refs.flatMap(ref=>{if(ref.kind!==material.kind||ref.id!==material.id)return [ref];if(inserted)return [];inserted=true;return [material];}).concat(inserted?[]:[material]));
    setNotice(sameMaterial?'已明确用所选版本替换同 ID 的所有原取用；其他引用保持。':'已加入目录中所选的确切版本。');
  }
  const selectedTarget=selected?.collection==='panels'?{kind:'panel' as const,id:selected.value.id,version:selected.value.version}:selected?.collection==='shots'?{kind:'shot' as const,id:selected.value.id,version:selected.value.version}:null;
  const sameTarget=!!(target&&selectedTarget&&target.kind===selectedTarget.kind&&target.id===selectedTarget.id);
  const selectedRoot=selected?.collection==='anchors'?selected.value:null;
  const rootDetails=source.kind==='create_view'&&root?.id===source.root.id&&root.version===source.root.version?source.root:selectedRoot&&root?.id===selectedRoot.id&&root.version===selectedRoot.version?selectedRoot:null;
  return <section className="anchor-native-editor"><header><h3>{names[source.kind]}</h3><p>固定基线 {source.head.snapshotRevision}/{source.head.writeVersion} · {source.head.projectId}</p><button type="button" disabled={blocked} onClick={()=>{changed();onClose();}}>保留正式记录，关闭本次编辑</button></header>
    <fieldset disabled={blocked}>
      {choices.size>0&&<section className="anchor-native-retention"><h4>明确保留指定原生来源</h4><p>默认要求当前来源。根／派生的固定素材依赖随所选版本读取；目标只保留确切对象记录，不证明整段渲染依赖。勾选不是权限或媒体证明。改变来源引用会清除本组选择，需重新确认。</p>{[...choices].map(([key,pin])=><label key={key} className="anchor-native-retention-choice"><input type="checkbox" checked={retainedKeys.includes(key)} onChange={event=>{changed();setRetainedKeys(event.target.checked?[...retainedKeys,key]:retainedKeys.filter(value=>value!==key));}}/><span><code>{pin.collection} {pin.id} / v{pin.version}</code> · {pin.collection==='panels'||pin.collection==='shots'?'保留确切目标记录':'保留确切来源及固定素材依赖'}</span></label>)}{selectedRetentions.length>0&&<label>本次明确保留理由<textarea value={retentionReason} maxLength={500} onChange={event=>{changed();setRetentionReason(event.target.value);}}/></label>}</section>}
      {source.kind!=='binding'?<><label>名称<input value={label} maxLength={256} onChange={event=>{changed();setLabel(event.target.value);}}/></label><label>{source.kind==='revise_anchor'?'完整说明':'方向、景别或情绪说明'}<textarea value={text} maxLength={source.kind==='revise_anchor'?16_384:256} onChange={event=>{changed();setText(event.target.value);}}/></label>
        {source.kind==='revise_anchor'&&<p>修订 {source.root.id} / v{source.root.version}，类别 {source.root.kind} 固定。原生引擎分配下一版本，不覆盖历史。</p>}
        {source.kind==='revise_anchor'&&<AnchorProductionFields kind={source.root.kind} value={production} sceneSource={{client,projectId,head:source.head,active,blocked}} onChange={value=>{changed(true);setProduction(value);}}/>}
        {(source.kind==='create_view'||source.kind==='revise_view')&&<section><label>声音情绪 key（可空）<input value={voiceEmotion} maxLength={64} onChange={event=>{changed();setVoiceEmotion(event.target.value);}}/></label><p>仅声音根可使用；必须来自当前引用的确切根版本。清空会移除这次修订的情绪 key。</p>{rootDetails?.production?.kind==='voice'&&<label>从已读根定义选择<select value={voiceEmotion} onChange={event=>{changed();setVoiceEmotion(event.target.value);}}><option value="">不设固定情绪</option>{rootDetails.production.emotions.map(emotion=><option key={emotion.key} value={emotion.key}>{emotion.label} · {emotion.key}</option>)}</select></label>}</section>}
        {(source.kind==='create_view'||source.kind==='revise_view')&&<label>场景轴线方向<select value={sceneOrientation??''} onChange={event=>{const value=event.target.value;changed();if(!value)setSceneOrientation(undefined);else{const parsed=SceneViewOrientationSchema.safeParse(value);if(parsed.success)setSceneOrientation(parsed.data);}}}><option value="">保留自由视图说明，不设场景轴线方向</option><option value="forward">正打 · 轴线起点朝终点</option><option value="reverse">反打 · 轴线终点朝起点</option><option value="wide">站位全景 · 同时展示两端</option></select><span>仅场景根可设置轴线方向；根版本必须已有完整场次、地点和轴线。每个视图始终直接引用根版本。</span></label>}
        {root&&<><p>确切根版本：<code>{root.id} / v{root.version}</code>。不从其他派生视图生成。</p>{(source.kind==='revise_view'||source.kind==='create_view')&&selectedRoot&&selectedRoot.id===root.id&&selectedRoot.version!==root.version&&<button type="button" onClick={()=>{changed(true);setRoot({kind:'anchor',id:selectedRoot.id,version:selectedRoot.version});setAsset(null);setNotice('已明确改用所选根版本，并移除旧派生媒体引用；本次仅准备文字／派生计划，不自动生成。');}}>明确改用目录所选根 v{selectedRoot.version}，移除旧派生媒体</button>}</>}
        {source.kind==='create_view'?<p>新派生视图初始没有媒体引用，尚未提交任何生成任务。</p>:asset?<><details><summary>保留的确切媒体元数据，未加载文件</summary><pre>{JSON.stringify(asset,null,2)}</pre></details><button type="button" onClick={()=>{changed(true);setAsset(null);}}>明确移除这次修订的媒体引用</button></>:<p>这次修订没有媒体引用；不会删除历史版本中的媒体。</p>}
        <button type="button" disabled={!label.trim()||!text.trim()||selectedRetentions.length>0&&!retentionReason.trim()} onClick={freeze}>重读基线后冻结候选，先核对</button>
      </>:<>
        {target&&<p>目标 {target.kind}：<code>{target.id} / v{target.version}</code>。绑定 ID 的目标身份不能迁移。</p>}
        {sameTarget&&selectedTarget&&target?.version!==selectedTarget.version&&<button type="button" onClick={()=>{changed(true);setTarget(selectedTarget);setNotice('已明确选择同一目标的目录版本；其他取用引用没有自动更新。');}}>明确改用所选目标 v{selectedTarget.version}</button>}
        <p>{source.binding?`修订绑定 ${source.binding.id} / v${source.binding.version}`:'新建独立绑定'} · {refs.length}/64 项取用。下列版本固定，不自动跟随最新。</p>
        <ol>{refs.map((ref,index)=><li key={`${ref.kind}:${ref.id}:${ref.version}`}><code>{ref.kind} {ref.id} / v{ref.version}</code><button type="button" onClick={()=>{changed(true);setRefs(refs.filter((_,position)=>position!==index));}}>明确移除此取用</button></li>)}</ol>
        {material?<button type="button" disabled={!sameMaterial&&refs.length>=64||refs.filter(ref=>ref.kind===material.kind&&ref.id===material.id).length===1&&refs.some(ref=>ref.kind===material.kind&&ref.id===material.id&&ref.version===material.version)} onClick={addMaterial}>{sameMaterial?'明确替换同 ID 原取用为':'加入所选素材'} v{material.version}</button>:<p>在同一基线的根锚点或派生视图目录选择素材后，再明确加入；每个版本均保留完整 ID。</p>}
        <button type="button" disabled={!target||refs.length===0||selectedRetentions.length>0&&!retentionReason.trim()} onClick={freeze}>重读基线后冻结取用候选，先核对</button>
      </>}
    </fieldset>{notice&&<p role="status">{notice}</p>}<p>页面只准备候选。媒体生成、费用和正式采用均另行操作；需要当前素材时，旧引用须明确处理，不能借新版本元数据补造历史。</p>
  </section>;
}
