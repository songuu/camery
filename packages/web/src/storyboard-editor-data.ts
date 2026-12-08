import {z} from 'zod';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {StoryboardEditableObjectSchema,StoryboardNativeEditSchema} from '@camery/ir/storyboard-native-prepare';
import {jsonEqual,type StoryboardNativeEdit} from '@camery/ir/storyboard-native-match';
import {isPlannedShotTake} from '@camery/ir/shot-take';
import {WorkbenchSnapshotSchema,type WorkbenchState} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {StoryboardPublicAssetSchema} from '@camery/ir/storyboard-workbench';
import {ApiError} from './api.js';
import type {StoryboardEditableObject} from './storyboard-native-pending.js';

export const STORYBOARD_SOURCE_BYTES=2_097_152;
export const StoryboardReadCollectionSchema=z.enum(['segments','shot_takes','panels','shots','assets','asset_references','renditions','characters']);
export type StoryboardReadCollection=z.infer<typeof StoryboardReadCollectionSchema>;
// A directory declaration is not a file handle; the source projection intentionally excludes local paths.
const PublicAsset=StoryboardPublicAssetSchema;
const SourceRow=z.discriminatedUnion('collection',[
  ...StoryboardEditableObjectSchema.options,
  z.strictObject({collection:z.literal('shots'),value:StoryboardPackageV09.shape.shots.element}),
  z.strictObject({collection:z.literal('assets'),value:PublicAsset}),
  z.strictObject({collection:z.literal('asset_references'),value:StoryboardPackageV09.shape.asset_references.element}),
  z.strictObject({collection:z.literal('renditions'),value:StoryboardPackageV09.shape.renditions.element}),
  z.strictObject({collection:z.literal('characters'),value:StoryboardPackageV09.shape.characters.element})
]);
export const StoryboardSourceRowSchema=SourceRow;
export type StoryboardSourceRow=z.infer<typeof SourceRow>;
export const sourcePin=(ref:{id:string;version:number})=>ref.id+'/'+ref.version;
export function captureStoryboardSourcePage(input:unknown,head:WorkbenchState,collection:StoryboardReadCollection){
  try{const value=WorkbenchSnapshotSchema.parse(snapshotJson(input,1_048_576,65536));if(head.schemaVersion!=='0.9.0-draft'||value.projectKey!==head.projectKey||value.projectId!==head.projectId||value.schemaVersion!==head.schemaVersion||value.snapshotRevision!==head.snapshotRevision||value.writeVersion!==head.writeVersion||value.scope.kind!=='project'||value.scope.id!==head.projectId||value.renditionId!==null||value.counts.some(row=>row.collection!==collection)||value.rows.some(row=>row.ref.collection!==collection||row.role!=='owned'))throw new ApiError('CONFLICT');
    const rows=value.rows.map(row=>SourceRow.parse({collection,value:row.value})),total=value.counts.find(row=>row.collection===collection)?.count??0;if(total<rows.length||new Set(rows.map(row=>row.value.id)).size!==rows.length)throw new ApiError('BAD_RESPONSE');return {rows,total,nextCursor:value.nextCursor};
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
export function mergeStoryboardSources(original:readonly StoryboardSourceRow[],added:readonly StoryboardSourceRow[]):StoryboardSourceRow[]{
  const map=new Map(original.map(row=>[row.value.id,row]));for(const row of added){const before=map.get(row.value.id);if(before&&!jsonEqual(before,row))throw new ApiError('CONFLICT');map.set(row.value.id,row);}try{return z.array(SourceRow).max(1000).parse(snapshotJson([...map.values()],STORYBOARD_SOURCE_BYTES,65536));}catch{throw new ApiError('INPUT_LIMIT');}
}
export const storyboardCollectionLabels:Record<StoryboardReadCollection,string>={segments:'素材段',shot_takes:'镜头取用',panels:'关键帧槽位',shots:'正式镜头',assets:'素材声明',asset_references:'素材引用',renditions:'表现版本',characters:'角色'};
export function sourceTitle(row:StoryboardSourceRow):string{
  switch(row.collection){case 'segments':return row.value.purpose;case 'shot_takes':return (isPlannedShotTake(row.value)?'规划取用':'具体素材取用')+' · '+row.value.shot_id;case 'panels':return row.value.description;case 'shots':return row.value.visual_purpose;case 'assets':return row.value.description;case 'asset_references':return row.value.purpose+' · '+row.value.asset_id;case 'renditions':return row.value.label;case 'characters':return row.value.name;}
}
const raw=z.string();
export const StoryboardFormFieldsSchema=z.strictObject({renditionId:raw,targetMode:raw,purpose:raw,plannedDuration:raw,headHandle:raw,tailHandle:raw,priority:raw,continuityPin:raw,shotId:raw,segmentPin:raw,materialization:raw,mediaPin:raw,sourceIn:raw,sourceOut:raw,timelineOffset:raw,rateNumerator:raw,rateDenominator:raw,audioPolicy:raw,speakerId:raw,status:raw,description:raw,position:raw,offsetRatio:raw,candidateRefs:raw,adoptedRef:raw});
export type FormField=keyof z.infer<typeof StoryboardFormFieldsSchema>;
export interface StoryboardForm{collection:StoryboardEditableObject['collection'];id:string;original:StoryboardEditableObject|null;fields:Record<FormField,string>}
export function newStoryboardForm(collection:StoryboardForm['collection'],id:string,original:StoryboardEditableObject|null=null):StoryboardForm{
  const f:StoryboardForm['fields']={renditionId:'',targetMode:'',purpose:'',plannedDuration:'',headHandle:'0',tailHandle:'0',priority:'normal',continuityPin:'',shotId:'',segmentPin:'',materialization:'planned',mediaPin:'',sourceIn:'',sourceOut:'',timelineOffset:'0',rateNumerator:'1',rateDenominator:'1',audioPolicy:'mute',speakerId:'',status:'candidate',description:'',position:'start',offsetRatio:'',candidateRefs:'',adoptedRef:''};
  if(original)switch(original.collection){
    case 'segments':{const v=original.value;Object.assign(f,{renditionId:v.rendition_id,targetMode:v.target_mode,purpose:v.purpose,plannedDuration:String(v.planned_duration),headHandle:String(v.handles.head),tailHandle:String(v.handles.tail),priority:v.priority,continuityPin:v.continuity_from?sourcePin(v.continuity_from):''});break;}
    case 'shot_takes':{const v=original.value;Object.assign(f,{shotId:v.shot_id,segmentPin:sourcePin(v.segment_revision_id),materialization:isPlannedShotTake(v)?'planned':'concrete',mediaPin:v.media_asset_id?sourcePin(v.media_asset_id):'',sourceIn:v.source_in===null?'':String(v.source_in),sourceOut:v.source_out===null?'':String(v.source_out),plannedDuration:isPlannedShotTake(v)?String(v.planned_duration):'',timelineOffset:String(v.timeline_offset),rateNumerator:String(v.playback_rate.numerator),rateDenominator:String(v.playback_rate.denominator),audioPolicy:v.audio_policy,speakerId:v.visible_speaker_id??'',status:v.status});break;}
    case 'panels':{const v=original.value;Object.assign(f,{shotId:v.shot_id,description:v.description,position:v.position,offsetRatio:v.position==='intermediate'?String(v.offset_ratio):'',candidateRefs:v.candidate_asset_ref_ids.join(','),adoptedRef:v.adopted_asset_ref_id??''});break;}
  }
  return {collection,id,original,fields:f};
}
const numeric=(text:string)=>{if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text.trim())||!Number.isFinite(Number(text)))throw new ApiError('INVALID_REQUEST');return Number(text);};
export function compileStoryboardForm(form:StoryboardForm,bank:readonly StoryboardSourceRow[]):StoryboardNativeEdit{
  const f=form.fields,original=form.original,valueVersion=original?.value.version??1;
  const pin=(collection:StoryboardReadCollection,text:string,retained:{id:string;version:number}|null)=>{const row=bank.find(row=>row.collection===collection&&sourcePin(row.value)===text);if(row)return {id:row.value.id,version:row.value.version};if(retained&&sourcePin(retained)===text)return retained;throw new ApiError('INVALID_REQUEST');};
  const id=(collection:StoryboardReadCollection,text:string,retained:string|null)=>{if(text&&((retained!==null&&text===retained)||bank.some(row=>row.collection===collection&&row.value.id===text)))return text;throw new ApiError('INVALID_REQUEST');};
  let body:unknown;
  if(form.collection==='segments'){
    const before=original?.collection==='segments'?original.value:null;body={id:form.id,version:valueVersion,rendition_id:id('renditions',f.renditionId,before?.rendition_id??null),target_mode:f.targetMode,purpose:f.purpose,planned_duration:numeric(f.plannedDuration),handles:{head:numeric(f.headHandle),tail:numeric(f.tailHandle)},priority:f.priority,continuity_from:f.continuityPin?pin('assets',f.continuityPin,before?.continuity_from??null):null};
  }else if(form.collection==='shot_takes'){
    const before=original?.collection==='shot_takes'?original.value:null,common={id:form.id,version:valueVersion,shot_id:id('shots',f.shotId,before?.shot_id??null),segment_revision_id:pin('segments',f.segmentPin,before?.segment_revision_id??null),timeline_offset:numeric(f.timelineOffset),playback_rate:{numerator:numeric(f.rateNumerator),denominator:numeric(f.rateDenominator)},audio_policy:f.audioPolicy,visible_speaker_id:f.speakerId?id('characters',f.speakerId,before?.visible_speaker_id??null):null,status:f.status};
    if(f.materialization==='planned')body={...common,materialization:'planned',media_asset_id:null,source_in:null,source_out:null,planned_duration:numeric(f.plannedDuration)};
    else if(f.materialization==='concrete')body={...common,media_asset_id:pin('assets',f.mediaPin,before?.media_asset_id??null),source_in:numeric(f.sourceIn),source_out:numeric(f.sourceOut)};else throw new ApiError('INVALID_REQUEST');
  }else{
    const before=original?.collection==='panels'?original.value:null,refs=f.candidateRefs?f.candidateRefs.split(','):[];if(new Set(refs).size!==refs.length)throw new ApiError('INVALID_REQUEST');for(const ref of refs)id('asset_references',ref,before?.candidate_asset_ref_ids.includes(ref)?ref:null);
    body={id:form.id,version:valueVersion,shot_id:id('shots',f.shotId,before?.shot_id??null),description:f.description,position:f.position,...(f.position==='intermediate'?{offset_ratio:numeric(f.offsetRatio)}:{}),candidate_asset_ref_ids:refs,adopted_asset_ref_id:f.adoptedRef?id('asset_references',f.adoptedRef,before?.adopted_asset_ref_id??null):null};
  }
  try{const row=StoryboardEditableObjectSchema.parse({collection:form.collection,value:body});if(original&&jsonEqual(original,row))throw new ApiError('INVALID_REQUEST');return StoryboardNativeEditSchema.parse({collection:form.collection,change:original?{kind:'revise',expectedVersion:valueVersion,value:row.value}:{kind:'create',value:row.value}});}catch{throw new ApiError('INVALID_REQUEST');}
}
