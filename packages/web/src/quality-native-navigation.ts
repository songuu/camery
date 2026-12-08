import {QualityNativeSourceResultSchema,type QualityNativeSourceResult,type QualityNativeSourceQuery,type QualityLaunchSourceQuery} from '@camery/ir/quality-launch';
import {snapshotJson} from '@camery/methods/json';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

export interface QualityNativeSourceNavigation{readonly reference:QualityNativeSourceResult;readonly sequence:number}
type NativeScriptSource=Omit<QualityNativeSourceResult,'source'>&{source:Omit<Extract<QualityNativeSourceResult['source'],{kind:'screenplay'}>,'kind'>};
export function captureQualityNativeReference(input:unknown):QualityNativeSourceResult{
  try{const value=QualityNativeSourceResultSchema.parse(snapshotJson(input,32768));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export function qualityNativeReadQuery(reference:QualityNativeSourceResult):QualityNativeSourceQuery{return {nativeProjectId:reference.nativeProjectId,episodeId:reference.episodeId,scriptChangeId:reference.scriptChangeId,expectedScriptDigest:reference.scriptDigest};}
export function qualityNativeForm(reference:QualityNativeSourceResult):QualityLaunchSourceQuery{
  if(reference.source.kind!=='screenplay')throw new ApiError('INVALID_REQUEST');return {kind:'screenplay',objectId:reference.source.candidateId,variant:'reviewed'};
}
/** Handoff may advance from ledger_pending to ready; the immutable writing identity and native receipt must remain identical. */
export function nativeScriptSourceMatches(reference:NativeScriptSource,actual:NativeScriptSource):boolean{
  const left=reference.source,right=actual.source;if(!left.finalization||!right.finalization)return false;
  return reference.tenantId===actual.tenantId&&reference.projectKey===actual.projectKey&&reference.subjectId===actual.subjectId&&reference.nativeProjectId===actual.nativeProjectId&&reference.packageId===actual.packageId&&reference.episodeId===actual.episodeId&&reference.scriptChangeId===actual.scriptChangeId&&reference.scriptDigest===actual.scriptDigest&&reference.adoptedRevision===actual.adoptedRevision&&left.candidateId===right.candidateId&&left.variant===right.variant&&left.expectedPreparationDigest===right.expectedPreparationDigest&&left.expectedReviewDigest===right.expectedReviewDigest&&left.finalization.target.tenantId===right.finalization.target.tenantId&&left.finalization.target.projectId===right.finalization.target.projectId&&left.finalization.changeId===right.finalization.changeId&&left.finalization.expectedReceiptDigest===right.finalization.expectedReceiptDigest;
}
export function qualityNativeReferenceMatches(reference:QualityNativeSourceResult,actual:QualityNativeSourceResult):boolean{
  const left=reference.source,right=actual.source;if(left.kind!=='screenplay'||right.kind!=='screenplay')return false;
  return nativeScriptSourceMatches({...reference,source:left},{...actual,source:right});
}
