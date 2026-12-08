import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {StableId,DialogueLine} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {NativeTrendSelectorSchema} from '@camery/ir/native-trend-source';
import {TrendReviewSourceTextQuerySchema,type TrendReviewSourceText} from '@camery/ir/trend-review-sources';
import {captureLineCommentNavigationReference,type LineCommentNavigationReference} from './line-comment-navigation.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const stable=StableId.refine(value=>value.length===26),positive=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const Reference=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,
  source:z.strictObject({nativeProjectId:stable,packageId:stable,episodeId:stable,expectedSnapshotRevision:positive,expectedWriteVersion:positive,
    selector:NativeTrendSelectorSchema.refine(value=>value.stage==='screenplay'&&['scenes','beats','lines'].includes(value.collection)),voiceKind:DialogueLine.shape.kind.nullable(),
  }).refine(value=>(value.selector.collection==='lines')===(value.voiceKind!==null)),sourceStatus:z.literal('observed_formal_field'),
});
export type TrendFormalSourceReference=z.infer<typeof Reference>;
export interface TrendFormalSourceNavigation{reference:Readonly<TrendFormalSourceReference>;sequence:number}
export function captureTrendFormalSourceReference(input:unknown):TrendFormalSourceReference{
  try{const value=Reference.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
/** Keep the existing complete line reference for discussion; project only the fields used by literal research. */
export function trendFormalSourceFromLine(input:LineCommentNavigationReference):TrendFormalSourceReference{
  const reference=captureLineCommentNavigationReference(input),source=reference.source;
  return captureTrendFormalSourceReference({version:1,tenantId:reference.tenantId,projectKey:reference.projectKey,subjectId:reference.subjectId,source:{nativeProjectId:source.nativeProjectId,packageId:source.packageId,episodeId:source.episodeId,expectedSnapshotRevision:source.expectedSnapshotRevision,expectedWriteVersion:source.expectedWriteVersion,
    selector:{stage:'screenplay',collection:'lines',objectId:source.lineId,objectVersion:source.lineVersion,field:'/text'},voiceKind:source.kind},sourceStatus:'observed_formal_field'});
}
export function trendFormalSourceHeadMatches(reference:TrendFormalSourceReference,head:{projectId:string;snapshotRevision:number;writeVersion:number}):boolean{
  const source=reference.source;return head.projectId===source.nativeProjectId&&head.snapshotRevision===source.expectedSnapshotRevision&&head.writeVersion===source.expectedWriteVersion;
}
export function trendFormalSourceTextQuery(reference:TrendFormalSourceReference,start=0,end?:number){
  const source=reference.source;
  return TrendReviewSourceTextQuerySchema.parse({address:{mode:'native'},query:{selector:source.selector,expectedSnapshotRevision:source.expectedSnapshotRevision,expectedWriteVersion:source.expectedWriteVersion,start,...(end===undefined?{}:{end})}});
}
export function trendFormalSourceTextMatches(reference:TrendFormalSourceReference,value:TrendReviewSourceText):boolean{
  const source=reference.source,selected=value.selection,selector=selected.selector,expected=source.selector;
  return value.tenantId===reference.tenantId&&value.projectKey===reference.projectKey&&value.subjectId===reference.subjectId&&value.address.mode==='native'&&value.source.kind==='native_head'
    &&value.source.projectId===source.nativeProjectId&&value.source.packageId===source.packageId&&value.source.snapshotRevision===source.expectedSnapshotRevision&&value.source.writeVersion===source.expectedWriteVersion
    &&selector.stage===expected.stage&&selector.collection===expected.collection&&selector.objectId===expected.objectId&&selector.objectVersion===expected.objectVersion&&selector.field===expected.field&&selected.episodeId===source.episodeId&&selected.voiceKind===source.voiceKind;
}
export function trendFormalSourceLabel(reference:TrendFormalSourceReference):string{return reference.source.selector.collection==='scenes'?'场景正文':reference.source.selector.collection==='beats'?'节拍摘要':'台词原文';}
