import {ModelShootabilityQuerySchema,ModelShootabilitySourceSchema,ModeCapabilitySnapshotSchema,ModelShootabilityReportBodySchema,modelShootabilitySourceMatches,MODEL_SHOOTABILITY_RULE_VERSION,MODEL_SHOOTABILITY_QUERY_BYTES,MODEL_SHOOTABILITY_SOURCE_BYTES,MODEL_SHOOTABILITY_REPORT_BYTES,type ModelShootabilityIssue,type ModeCapabilitySnapshot} from '@camery/ir/model-shootability';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {compare,seconds} from '@camery/timeline';

export class ModelShootabilityError extends Error{override readonly name='ModelShootabilityError';constructor(readonly code:'INVALID_INPUT'|'CONFLICT'|'INPUT_LIMIT',readonly context:string){super(`${code}: ${context}`);}}
type Capability=NonNullable<ModelShootabilityIssue['capability']>;
const known=(row:{value:unknown;verification:string})=>row.value!==null&&row.verification!=='unverified';
/** Deterministic declarations and lexical observations only; no model, mutation or artistic-quality certificate. */
export function analyzeModelShootability(input:{query:unknown;source:unknown;mode:unknown;modeCatalogDigest:string}){
  let q:ReturnType<typeof ModelShootabilityQuerySchema.parse>,s:ReturnType<typeof ModelShootabilitySourceSchema.parse>,mode:ModeCapabilitySnapshot;
  try{q=ModelShootabilityQuerySchema.parse(snapshotJson(input.query,MODEL_SHOOTABILITY_QUERY_BYTES,65536));s=ModelShootabilitySourceSchema.parse(snapshotJson(input.source,MODEL_SHOOTABILITY_SOURCE_BYTES,65536));mode=ModeCapabilitySnapshotSchema.parse(snapshotJson(input.mode,524288,65536));}catch(problem){throw new ModelShootabilityError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT','complete model assessment declarations');}
  if(input.modeCatalogDigest!==q.expectedModeCatalogDigest||!modelShootabilitySourceMatches(q,s,mode))throw new ModelShootabilityError('CONFLICT','exact installed mode and native source');
  const issues:ModelShootabilityIssue[]=[],selected=s.shots.find(row=>row.id===q.shot.id)!,caps=mode.capabilities,shotRef={collection:'shots' as const,id:selected.id,version:selected.version},segmentRef=s.segment?{collection:'segments' as const,id:s.segment.id,version:s.segment.version}:shotRef;
  function issue(code:string,severity:ModelShootabilityIssue['severity'],capability:ModelShootabilityIssue['capability'],object:ModelShootabilityIssue['object'],path:string,problem:string,audienceImpact:string,suggestion:string,quote:ModelShootabilityIssue['quote']=null){issues.push({id:`${MODEL_SHOOTABILITY_RULE_VERSION}:${code}:${issues.length}`,code,severity,capability,object,path,quote,problem,audienceImpact,suggestion});}
  function missing(cap:Capability,path:string,object:ModelShootabilityIssue['object']=shotRef){issue('CAPABILITY_UNKNOWN','unknown',cap,object,path,`${cap} 尚无可用证据，未核实值不作为支持声明。`,'无法据此确认原分镜要求可以保留。','补齐该模式版本的能力证据，或明确选择已有对应声明的模式。');}
  if(q.layer==='keyframe'?mode.kind!=='image':mode.kind!=='video'&&mode.kind!=='lipsync')issue('MODE_KIND_MISMATCH','block',null,shotRef,'/mode','模式类型与本次关键帧／视频目标不符。','无法获得本次规划需要的输出类型。','明确另选对应目标的模式，保留原分镜稿。');
  if(!mode.layers.includes(q.layer))issue('COMPILER_LAYER_MISSING','block',null,shotRef,'/layer','该模式未安装本次目标的提示编译层。','分镜要求不能通过当前编译路径表达。','明确选择具有该层的模式版本，不借用锚点层代替分镜层。');
  if(q.layer==='video'){
    if(!s.segment)issue('GENERATION_DURATION_UNBOUND','unknown','durationSeconds',shotRef,'/segment','尚未选择生成素材段；成片镜头时长不是一次生成长度。','取用与生成长度的差别可能截断动作或节奏。','明确选择素材段，按包含头尾余量的总时长比较。');
    else{
      if(!known(caps.durationSeconds))missing('durationSeconds','/planned_duration',segmentRef);else{const range=caps.durationSeconds.value!;if(compare(seconds(s.segment.planned_duration),seconds(range.min))<0||compare(seconds(s.segment.planned_duration),seconds(range.max))>0)issue('DURATION_OUTSIDE_MODE','block','durationSeconds',segmentRef,'/planned_duration',`素材段总时长 ${s.segment.planned_duration} 秒不在声明的 ${range.min}–${range.max} 秒内。`,'一次生成可能不能覆盖动作与取用余量。','明确拆分／修订素材段或另选模式，不自动改正式镜头时长。');}
      if(s.association==='unbound')issue('SHOT_SEGMENT_UNBOUND','unknown',null,shotRef,'/segment','本镜尚无取用这份精确素材段版本的正式记录。','尚不能说明这次生成如何服务最终镜头。','明确建立或修订取用关系，再评估完整正式关联。');
      if(s.segment.target_mode!==mode.pin.id)issue('SEGMENT_MODE_DIFFERS','warn',null,segmentRef,'/target_mode','素材段现有目标模式文字与本次明确选择的模式 ID 不同。','替代方案尚未反映到正式规划。','保留结果供比较，需要换模式时另建明确规划修订。');
      if(s.segment.continuity_from)issue('CONTINUITY_INPUT_NOT_ASSUMED','warn',null,segmentRef,'/continuity_from','接续来源是追踪关系，不会自动变成本次帧输入。','接戏所需的画面约束可能尚未进入模型输入。','明确准备帧素材与槽位，再建立生成准备单。');
    }
  }
  const ratio=s.rendition.kind==='video'?s.rendition.aspect_ratio:null;
  if(ratio===null)issue('VIDEO_RENDITION_REQUIRED','block','aspectRatios',shotRef,'/rendition_id','当前表现版本没有视频画幅声明。','无法按该表现版本确认画面输出。','选择实际视频表现版本后重新评估。');
  else if(!known(caps.aspectRatios))missing('aspectRatios','/aspect_ratio');else if(!caps.aspectRatios.value!.includes(ratio))issue('ASPECT_RATIO_UNSUPPORTED','block','aspectRatios',shotRef,'/aspect_ratio',`正式画幅 ${ratio} 不在该模式声明内。`,'自动换画幅可能丢失人物与空间关系。','明确换模式或另建表现版本，不静默裁切。');
  if(q.resolution===null)issue('RESOLUTION_NOT_SELECTED','unknown','resolutions',shotRef,'/resolution','本次未明确选择输出分辨率。','无法确认画面规格与模式相容。','明确选择本次尺寸，不推断默认分辨率。');
  else if(!known(caps.resolutions))missing('resolutions','/resolution');else if(!caps.resolutions.value!.some(size=>size.width===q.resolution!.width&&size.height===q.resolution!.height))issue('RESOLUTION_UNSUPPORTED','block','resolutions',shotRef,'/resolution',`${q.resolution.width}×${q.resolution.height} 不在声明尺寸内。`,'缩放或裁切可能改变细节可读性。','明确选择支持的尺寸或另选模式，保留原画面要求。');
  for(const [role,key] of [['first_frame','firstFrame'],['last_frame','lastFrame']] as const)if(q.inputs.some(row=>row.role===role)){if(!known(caps[key]))missing(key,'/inputs');else if(caps[key].value!==true)issue('FRAME_ROLE_UNSUPPORTED','block',key,shotRef,'/inputs',`模式声明不支持本次${role==='first_frame'?'首帧':'尾帧'}要求。`,'关键状态可能无法保持到预定画面。','明确调整帧方案或换模式，不丢弃已选帧。');}
  for(const [required,key] of [[q.nativeAudio,'nativeAudio'],[q.layer==='video'&&(q.lipsync||s.shots.some(shot=>shot.production_tier==='lipsync')),'lipsync']] as const)if(required){if(!known(caps[key]))missing(key,'/'+key);else if(caps[key].value!==true)issue('AUDIO_CAPABILITY_UNSUPPORTED','block',key,shotRef,'/'+key,`模式声明不支持本次${key==='lipsync'?'口型':'原生声音'}要求。`,'口型或声音可能与叙事脱节。','明确采用独立声音／口型流程或另选模式，修改只形成候选。');}
  if(q.inputs.length){
    if(!known(caps.maxReferenceImages))missing('maxReferenceImages','/inputs');else if(q.inputs.length>caps.maxReferenceImages.value!)issue('REFERENCE_COUNT_EXCEEDED','block','maxReferenceImages',shotRef,'/inputs',`明确图片输入 ${q.inputs.length} 项，超过声明上限 ${caps.maxReferenceImages.value}。`,'省略参考可能造成角色或场景变化。','明确减少输入或换模式，不按优先级偷偷截断。');
    if(!known(caps.inputSlots))missing('inputSlots','/inputs');const slots=new Set<string>();
    for(const [index,row] of q.inputs.entries()){
      const asset=s.inputAssets[index]!,object={collection:'assets' as const,id:asset.id,version:asset.version};
      if(asset.mediaType!=='image')issue('INPUT_NOT_IMAGE','block',null,object,'/inputs/'+index,'图像槽位绑定的不是图像素材声明。','输入不能承担预定参考作用。','明确准备图像素材，不把视频或音频当作已提取的帧。');
      if(asset.status!=='ready')issue('INPUT_NOT_READY','block',null,object,'/status','素材尚未声明为 ready。','预定参考可能不能进入生成。','先完成素材准备和采用，再读取原版本。');
      if(asset.currentVersion===null)issue('INPUT_ID_RETIRED','unknown',null,object,'/id','素材身份已离开当前正式目录，保留了原历史声明。','不能确认原引用可供新的生成使用。','明确恢复或登记可用素材，运行时仍须读取实际文件。');else if(asset.currentVersion!==asset.version)issue('PINNED_OLD_INPUT','warn',null,object,'/version','本次明确使用旧素材版本，没有替换成最新版。','新旧画面差别可能影响一致性。','核对保留旧版本的意图；换版须明确选择。');
      if(known(caps.inputSlots)&&!caps.inputSlots.value!.some(slot=>slot.name===row.slot&&slot.modality==='image'))issue('IMAGE_SLOT_UNSUPPORTED','block','inputSlots',object,'/inputs/'+index+'/slot',`模式未声明图像槽位 ${row.slot}。`,'参考可能进入错误位置或无法消费。','明确选择模式声明的图像槽位。');
      if(slots.has(row.slot))issue('SLOT_MULTIPLICITY_UNKNOWN','unknown','inputSlots',object,'/inputs/'+index+'/slot','同槽位出现多项输入，档案未声明列表容量。','不明绑定方式可能覆盖一个参考。','明确核实列表槽位契约，不自行假定支持多输入。');slots.add(row.slot);
    }
  }
  const interactionPattern=/(?:打斗|搏斗|扭打|拥抱|亲吻|抓住|搀扶|推搡|抢夺|追逐|递给|接住)/u,effectPattern=/(?:爆炸|水花|火焰|镜面|碎裂|变形|穿透)/u;
  for(const shot of s.shots){
    const object={collection:'shots' as const,id:shot.id,version:shot.version},actors=new Set([...shot.start_state.characters,...shot.end_state.characters].map(row=>row.character_id)),interaction=interactionPattern.exec(shot.action),effect=effectPattern.exec(shot.action),quote=(match:RegExpExecArray)=>({start:match.index,end:match.index+match[0].length,text:match[0]});
    if(actors.size>1&&interaction)issue('MULTI_PERSON_INTERACTION','warn',null,object,'/action','多个已声明人物与互动词同时出现；仅为文本观察。','接触、遮挡与身份维持可能妨碍因果辨认。','比较动作起因、接触和反应分镜，保留原稿后再明确拆分。',quote(interaction));
    if(actors.size>1&&['orbit','handheld','track'].includes(shot.camera.movement))issue('MOVING_MULTI_PERSON_STAGING','warn',null,object,'/camera/movement','多人状态与复杂运动并存，档案没有调度质量证据。','人物位置或视线变化可能影响空间理解。','比较固定机位、减少同镜动作或拆成反应镜头，不把运动词当作已验证轨迹。');
    if(effect)issue('VISUAL_EFFECT_REVIEW','warn',null,object,'/action','动作含需复核的视觉变化词，档案未证明效果质量。','关键变化不清楚会影响事件可读性。','明确效果的必要信息，比较拆镜或另一表现方法；词面命中不证明事件实际发生。',quote(effect));
    if(q.layer==='video'&&(q.lipsync||shot.production_tier==='lipsync')&&!s.lines.some(line=>shot.beat_refs.includes(line.beat_id)&&line.kind==='on_screen'&&(line.only_rendition_ids===null||line.only_rendition_ids.includes(shot.rendition_id))))issue('VISIBLE_DIALOGUE_NOT_DECLARED','unknown','lipsync',object,'/beat_refs','该表现版本中未找到本镜的画内对白声明。','尚不能确认需要同步的可见说话内容。','明确对白、说话者和取用范围，再准备口型任务。');
  }
  const verdict=issues.some(row=>row.severity==='block')?'blocked':issues.length?'needs_review':'no_known_blocker',body=ModelShootabilityReportBodySchema.safeParse({contractVersion:1,ruleVersion:MODEL_SHOOTABILITY_RULE_VERSION,query:q,source:s,mode,modeCatalogDigest:input.modeCatalogDigest,issues,verdict,mediaProof:'not_loaded',generationState:'not_requested',budgetState:'not_reserved',nativeState:'not_changed',qualityProof:'not_evaluated'});
  if(!body.success||new TextEncoder().encode(JSON.stringify(body.data)).byteLength>MODEL_SHOOTABILITY_REPORT_BYTES-2048)throw new ModelShootabilityError('INPUT_LIMIT','complete model assessment result');return body.data;
}
