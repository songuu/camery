import type {ModeCapabilitySnapshot} from '@camery/ir/model-shootability';
import {frameModeKey,type FrameGenerationDraft} from './draft.js';

export interface FrameCapabilityNote{code:string;level:'block'|'unknown'|'info';message:string}
export function selectedFrameMode(draft:FrameGenerationDraft){const pin=draft.form.mode;return pin?draft.catalog?.entries.find(row=>frameModeKey(row.mode.pin)===frameModeKey(pin))?.mode??null:null;}
const known=<T,>(value:{value:T|null;verification:string})=>value.verification!=='unverified'?value.value:null;
const dimension=(text:string)=>/^[1-9][0-9]*$(?![\s\S])/.test(text)&&Number.isSafeInteger(Number(text))?Number(text):null;

/** Capability declarations provide suggestions only; they neither compile the prompt nor prove media/execution readiness. */
export function frameCapabilityNotes(draft:FrameGenerationDraft,compiled=false):FrameCapabilityNote[]{
  const notes:FrameCapabilityNote[]=[],add=(code:string,level:FrameCapabilityNote['level'],message:string)=>notes.push({code,level,message}),form=draft.form,mode=selectedFrameMode(draft);
  if(!draft.catalog)add('CATALOG_NOT_READ','unknown','尚未明确读取已安装模式目录。');
  else if(!draft.catalog.available)add('MODE_UNAVAILABLE','block','本次目录没有已安装模式，原参数保留。');
  if(!form.mode)add('MODE_NOT_SELECTED','block','请明确选择模式，不自动选用目录中的第一项。');
  else if(!mode)add('MODE_PIN_UNAVAILABLE','block','原模式版本／摘要不在本次目录中，请保留原稿并明确选择。');
  if(!mode)return notes;
  if(mode.kind!=='image'||!mode.layers.includes('keyframe'))add('UNSUPPORTED_LAYER','block','此模式未声明图像关键帧编译层。');
  const caps=mode.capabilities,ratios=known(caps.aspectRatios),sizes=known(caps.resolutions),slots=known(caps.inputSlots),maxReferences=known(caps.maxReferenceImages),width=dimension(form.width),height=dimension(form.height);
  if(!form.aspectRatio)add('RATIO_REQUIRED','block','请明确填写画幅。');
  else if(ratios===null)add('RATIO_UNKNOWN','unknown','此模式的画幅能力尚无可用声明。');
  else if(!ratios.includes(form.aspectRatio))add('UNSUPPORTED_RATIO','block','画幅不在原模式声明中，请明确选择支持值；原稿不会被改写。');
  if(width===null||height===null)add('RESOLUTION_REQUIRED','block','宽高保留原始输入，请补齐正整数字符串。');
  else if(sizes===null)add('RESOLUTION_UNKNOWN','unknown','此模式的尺寸能力尚无可用声明。');
  else if(!sizes.some(size=>size.width===width&&size.height===height))add('UNSUPPORTED_RESOLUTION','block','尺寸不在原模式声明中，不会自动取最近值。');
  const images=draft.context.imageInputs;
  if(images.length===0&&form.sceneSlot!=='')add('NO_SCENE_IMAGE','block','原镜头明确没有场景图片输入；请明确清空槽位，或另从已采用绑定起稿。');
  if(images.length>0){
    if(!form.sceneSlot)add('SCENE_SLOT_REQUIRED','block','原镜头的场景图片输入须明确分配槽位。');
    else if(slots===null)add('SLOTS_UNKNOWN','unknown','此模式的输入槽位能力尚无可用声明。');
    else if(!slots.some(slot=>slot.name===form.sceneSlot&&slot.modality==='image'))add('UNSUPPORTED_SCENE_SLOT','block','所填槽位未声明接受图片，原图片引用保留。');
    if(maxReferences===null)add('REFERENCE_LIMIT_UNKNOWN','unknown','此模式的图片数量上限尚无可用声明。');
    else if(images.length>maxReferences)add('REFERENCE_LIMIT','block','原场景图片输入超过此模式声明上限，不会静默丢弃图片。');
  }
  if(images.length>0)add('MEDIA_NOT_LOADED','unknown','原图片是确切引用，媒体读取／输入授权尚未完成。');
  else add('NO_IMAGE_INPUT','info','原镜头明确没有场景图片输入，未附加其他来源图片。');
  if(compiled)add('PROMPT_COMPILED','info','已取得当前条件的完整编译结果；这不证明媒体就绪或生成准备完成。');
  else add('PROMPT_NOT_COMPILED','unknown','当前条件尚无完整编译结果，手改不关闭来源过期检查。');
  add('EXECUTION_NOT_REQUESTED','info','尚未创建准备单、生成任务或费用预留。');return notes;
}
export function frameModeSuggestions(mode:ModeCapabilitySnapshot|null){return {ratios:mode?known(mode.capabilities.aspectRatios)??[]:[],sizes:mode?known(mode.capabilities.resolutions)??[]:[],slots:mode?(known(mode.capabilities.inputSlots)??[]).filter(slot=>slot.modality==='image'):[]};}
