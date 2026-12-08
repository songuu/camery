import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {StableId} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ScreenplayProductionRecordSchema} from '@camery/ir/screenplay-production';
import type {ScreenplayGenerationRecordsHeader} from '@camery/ir/screenplay-generation-records';
import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),nativeId=StableId.refine(value=>value.length===26);
export const ScreenplayProductionRunReferenceSchema=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,productionId:IntakeIdSchema,intentDigest:hash,productionRecordDigest:hash,nativeProjectId:nativeId,episodeId:nativeId,episodeNumber:z.int().min(1).max(100),runId:IntakeIdSchema,runDigest:hash,candidateId:IntakeIdSchema,preparationDigest:hash.nullable(),sourceStatus:z.literal('observed_original_generation')});
export type ScreenplayProductionRunReference=z.infer<typeof ScreenplayProductionRunReferenceSchema>;
export interface ScreenplayGenerationNavigation{readonly reference:ScreenplayProductionRunReference;readonly sequence:number}
export function captureScreenplayProductionRunReference(input:unknown):ScreenplayProductionRunReference{
  try{const value=ScreenplayProductionRunReferenceSchema.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
/** Only observed existing runs are navigable; planned/reserved identities do not prove a run exists. */
export function productionRunReference(input:unknown,episodeId:string):ScreenplayProductionRunReference{
  let record:z.infer<typeof ScreenplayProductionRecordSchema>;try{record=ScreenplayProductionRecordSchema.parse(snapshotJson(input,262144,65536));}catch{throw new ApiError('BAD_RESPONSE');}
  const row=record.episodes.find(value=>value.episodeId===episodeId);if(!row?.runDigest)throw new ApiError('INVALID_REQUEST');
  return captureScreenplayProductionRunReference({version:1,tenantId:record.tenantId,projectKey:record.projectKey,subjectId:record.subjectId,productionId:record.productionId,intentDigest:record.intentDigest,productionRecordDigest:record.recordDigest,nativeProjectId:record.nativeProjectId,episodeId:row.episodeId,episodeNumber:row.number,runId:row.runId,runDigest:row.runDigest,candidateId:row.candidateId,preparationDigest:row.preparationDigest,sourceStatus:'observed_original_generation'});
}
export function productionRunMatches(reference:ScreenplayProductionRunReference,header:ScreenplayGenerationRecordsHeader):boolean{
  return header.tenantId===reference.tenantId&&header.projectKey===reference.projectKey&&header.authorId===reference.subjectId&&header.runId===reference.runId&&header.runDigest===reference.runDigest&&header.candidateId===reference.candidateId&&header.nativeProjectId===reference.nativeProjectId&&header.episode.id===reference.episodeId&&header.episode.number===reference.episodeNumber&&(reference.preparationDigest===null||header.delivery?.preparationDigest===reference.preparationDigest);
}
export interface ScreenplayDeliveredCandidateReference{readonly tenantId:string;readonly projectKey:string;readonly candidateId:string;readonly preparationDigest:string;readonly contextDigest:string;readonly nativeProjectId:string;readonly episodeId:string;readonly sourceSnapshotRevision:number;readonly sourcePackageDigest:string}
export function deliveredCandidateReference(header:ScreenplayGenerationRecordsHeader):ScreenplayDeliveredCandidateReference|null{
  if(!header.delivery)return null;
  return Object.freeze({tenantId:header.tenantId,projectKey:header.projectKey,candidateId:header.delivery.candidateId,preparationDigest:header.delivery.preparationDigest,contextDigest:header.contextDigest,nativeProjectId:header.nativeProjectId,episodeId:header.episode.id,sourceSnapshotRevision:header.sourceSnapshotRevision,sourcePackageDigest:header.sourcePackageDigest});
}
/** Human-reviewed variants share the original preparation/context; no output is replaced or automatically read. */
export function deliveredCandidateMatches(reference:ScreenplayDeliveredCandidateReference,header:ScreenplayRecordsHeader):boolean{
  return reference.tenantId===header.tenantId&&reference.projectKey===header.projectKey&&reference.candidateId===header.candidateId&&reference.preparationDigest===header.preparationDigest&&reference.contextDigest===header.contextDigest&&reference.nativeProjectId===header.nativeProjectId&&reference.episodeId===header.episode.id&&reference.sourceSnapshotRevision===header.sourceSnapshotRevision&&reference.sourcePackageDigest===header.sourcePackageDigest;
}
