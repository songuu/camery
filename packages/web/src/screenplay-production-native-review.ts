import {snapshotJson} from '@camery/methods/json';
import {ScreenplayProductionRecordSchema,type ScreenplayProductionRecord} from '@camery/ir/screenplay-production';
import type {QualityNativeSourceResult} from '@camery/ir/quality-launch';
import type {ComplianceNativeSourceResult} from '@camery/ir/compliance-launch';
import {captureQualityNativeReference} from './quality-native-navigation.js';
import {captureComplianceNativeReference} from './compliance-native-navigation.js';
import {ApiError} from './api.js';

/** The production row is an observation; only the separately read original native proof supplies a review source. */
function bound(recordInput:unknown,episodeId:string,source:QualityNativeSourceResult|ComplianceNativeSourceResult):void{
  let record:ScreenplayProductionRecord;try{record=ScreenplayProductionRecordSchema.parse(snapshotJson(recordInput,262144,65536));}catch{throw new ApiError('BAD_RESPONSE');}
  const row=record.episodes.find(item=>item.episodeId===episodeId),writing='kind' in source.source?(source.source.kind==='screenplay'?source.source:null):source.source;
  if(!row?.changeId||!row.scriptReceiptDigest||!row.preparationDigest||!row.reviewDigest)throw new ApiError('INVALID_REQUEST');
  if(!writing||source.tenantId!==record.tenantId||source.projectKey!==record.projectKey||source.subjectId!==record.subjectId||source.nativeProjectId!==record.nativeProjectId||source.packageId!==record.packageId||source.episodeId!==row.episodeId||source.scriptChangeId!==row.changeId||source.scriptDigest!==row.scriptReceiptDigest||writing.candidateId!==row.candidateId||writing.variant!=='reviewed'||writing.expectedPreparationDigest!==row.preparationDigest||writing.expectedReviewDigest!==row.reviewDigest)throw new ApiError('CONFLICT');
}
export function productionNativeQualityReference(record:unknown,episodeId:string,input:unknown):QualityNativeSourceResult{
  const source=captureQualityNativeReference(input);bound(record,episodeId,source);return source;
}
export function productionNativeComplianceReference(record:unknown,episodeId:string,input:unknown):ComplianceNativeSourceResult{
  const source=captureComplianceNativeReference(input);bound(record,episodeId,source);return source;
}
