import {ComplianceNativeSourceResultSchema,type ComplianceNativeSourceResult,type ComplianceNativeSourceQuery,type ComplianceLaunchSourceQuery} from '@camery/ir/compliance-launch';
import {snapshotJson} from '@camery/methods/json';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {nativeScriptSourceMatches} from './quality-native-navigation.js';
import {ApiError} from './api.js';

export interface ComplianceNativeSourceNavigation{readonly reference:ComplianceNativeSourceResult;readonly sequence:number}
export function captureComplianceNativeReference(input:unknown):ComplianceNativeSourceResult{
  try{const value=ComplianceNativeSourceResultSchema.parse(snapshotJson(input,32768));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export function complianceNativeReadQuery(reference:ComplianceNativeSourceResult):ComplianceNativeSourceQuery{return {nativeProjectId:reference.nativeProjectId,episodeId:reference.episodeId,scriptChangeId:reference.scriptChangeId,expectedScriptDigest:reference.scriptDigest};}
export function complianceNativeForm(reference:ComplianceNativeSourceResult):ComplianceLaunchSourceQuery{return {candidateId:reference.source.candidateId,variant:'reviewed'};}
export function complianceNativeReferenceMatches(reference:ComplianceNativeSourceResult,actual:ComplianceNativeSourceResult):boolean{return nativeScriptSourceMatches(reference,actual);}
