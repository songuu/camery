import type {EditorialHeader,EditorialRunQuery} from '@camery/ir/editorial-review';
import type {QualityLaunchSourceQuery} from '@camery/ir/quality-launch';
import {qualityReferenceQuery,qualitySourceReferenceMatches,type QualitySourceReference} from './quality-source-navigation.js';
import type {QualityNativeSourceResult} from '@camery/ir/quality-launch';
import {captureQualityNativeReference} from './quality-native-navigation.js';
import {captureQualitySourceReference} from './quality-source-navigation.js';
import type {ComplianceNativeSourceResult} from '@camery/ir/compliance-launch';
import {captureComplianceNativeReference} from './compliance-native-navigation.js';
import {ApiError} from './api.js';

export type EditorialNativeRunReference=QualityNativeSourceResult|ComplianceNativeSourceResult;
export interface EditorialSourceRunPick extends EditorialRunQuery{runDigest:string;sourceTarget:QualityLaunchSourceQuery;versionReference?:QualitySourceReference;nativeReference?:EditorialNativeRunReference}
export type EditorialRunSourceReference=QualitySourceReference|EditorialNativeRunReference;
export function captureEditorialRunSourceReference(reference:EditorialRunSourceReference,kind:EditorialRunQuery['kind']):EditorialRunSourceReference{return reference.sourceStatus==='native_screenplay_adoption'?(kind==='quality'?captureQualityNativeReference(reference):captureComplianceNativeReference(reference)):captureQualitySourceReference(reference);}
export function editorialReferenceQuery(reference:EditorialRunSourceReference):QualityLaunchSourceQuery{
  if(reference.sourceStatus!=='native_screenplay_adoption')return qualityReferenceQuery(reference);
  const source=reference.source;if(!('candidateId' in source))throw new ApiError('INVALID_REQUEST');return {kind:'screenplay',objectId:source.candidateId,variant:'reviewed'};
}

/** The subject objectId can be an episode or synthetic Outline; only the original selection locates the run/candidate. */
export function matchingEditorialSources(header:EditorialHeader,target:QualityLaunchSourceQuery):EditorialHeader['sources']{
  return header.sources.filter(source=>source.origin?.kind===target.kind&&source.origin.objectId===target.objectId&&source.origin.variant===target.variant);
}

export function editorialSourceVersion(source:EditorialHeader['sources'][number],reference:EditorialRunSourceReference):'matched'|'different'|'not_loaded'{
  const selection=source.recordSelection;if(!selection)return 'not_loaded';
  if(reference.sourceStatus!=='native_screenplay_adoption')return qualitySourceReferenceMatches(reference,selection)?'matched':'different';
  const raw=reference.source,compliance=!('kind' in raw),expected='kind' in raw?(raw.kind==='screenplay'?raw:null):raw;
  // Compliance subjects use writing candidate IDs; quality subjects use native episode IDs.
  if(!expected||selection.kind!=='screenplay'||source.kind!=='screenplay'||source.objectId!==(compliance?expected.candidateId:reference.episodeId)||selection.candidateId!==expected.candidateId||selection.variant!==expected.variant||selection.expectedPreparationDigest!==expected.expectedPreparationDigest||selection.expectedReviewDigest!==expected.expectedReviewDigest)return 'different';
  const native=source.nativeOrigin,proof=expected.finalization;if(native===undefined||!proof)return 'not_loaded';if(native===null)return 'different';
  if(compliance&&native.episodeId===undefined)return 'not_loaded';if(native.episodeId!==undefined&&native.episodeId!==reference.episodeId)return 'different';
  return native.target.tenantId===proof.target.tenantId&&native.target.projectId===proof.target.projectId&&native.changeId===proof.changeId&&native.receiptDigest===proof.expectedReceiptDigest?'matched':'different';
}

/** Original version pins can match even when the historical source has since become changed. */
export function matchingEditorialVersionSources(header:EditorialHeader,reference:EditorialRunSourceReference):EditorialHeader['sources']{
  if(reference.tenantId!==header.tenantId||reference.projectKey!==header.projectKey||new Set(header.sources.map(source=>source.cycle)).size!==header.sources.length)return [];
  if(reference.sourceStatus==='native_screenplay_adoption'&&header.kind!==('kind' in reference.source?'quality':'compliance'))return [];
  return matchingEditorialSources(header,editorialReferenceQuery(reference)).filter(source=>editorialSourceVersion(source,reference)==='matched');
}
