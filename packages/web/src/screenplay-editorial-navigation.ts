import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {StableId} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ScreenplayRecordsHeaderSchema} from '@camery/ir/screenplay-records';
import type {QualityLaunchSource} from '@camery/ir/quality-launch';
import type {ComplianceLaunchSource} from '@camery/ir/compliance-launch';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),nativeId=StableId.refine(value=>value.length===26);
export const ScreenplayEditorialReferenceSchema=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,candidateId:IntakeIdSchema,variant:z.enum(['candidate','reviewed']),preparationDigest:hash,reviewDigest:hash.nullable(),contextDigest:hash,reportDigest:hash,nativeProjectId:nativeId,episodeId:nativeId,sourceSnapshotRevision:z.int().positive().max(Number.MAX_SAFE_INTEGER),sourcePackageDigest:hash,sourceStatus:z.literal('observed_screenplay_record')}).refine(value=>(value.variant==='candidate')===(value.reviewDigest===null));
export type ScreenplayEditorialReference=z.infer<typeof ScreenplayEditorialReferenceSchema>;
export interface ScreenplayEditorialNavigation{readonly reference:ScreenplayEditorialReference;readonly sequence:number}
export function captureScreenplayEditorialReference(input:unknown):ScreenplayEditorialReference{
  try{const value=ScreenplayEditorialReferenceSchema.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
/** Navigation retains the read variant. A superseded candidate never silently becomes reviewed. */
export function screenplayEditorialReference(input:unknown,subjectId:string):ScreenplayEditorialReference{
  let header:z.infer<typeof ScreenplayRecordsHeaderSchema>;try{header=ScreenplayRecordsHeaderSchema.parse(snapshotJson(input,983040,65536));}catch{throw new ApiError('BAD_RESPONSE');}
  if(header.variant==='candidate'&&header.review!==null)throw new ApiError('SOURCE_SUPERSEDED');if(header.variant==='reviewed'&&header.review===null)throw new ApiError('BAD_RESPONSE');
  return captureScreenplayEditorialReference({version:1,tenantId:header.tenantId,projectKey:header.projectKey,subjectId,candidateId:header.candidateId,variant:header.variant,preparationDigest:header.preparationDigest,reviewDigest:header.variant==='reviewed'?header.review!.digest:null,contextDigest:header.contextDigest,reportDigest:header.reportDigest,nativeProjectId:header.nativeProjectId,episodeId:header.episode.id,sourceSnapshotRevision:header.sourceSnapshotRevision,sourcePackageDigest:header.sourcePackageDigest,sourceStatus:'observed_screenplay_record'});
}
/** The preparation digest covers immutable writing context; launch source endpoints do not expose native IDs anew. */
export function qualityScreenplaySourceMatches(reference:ScreenplayEditorialReference,source:QualityLaunchSource):boolean{
  return source.kind==='screenplay'&&source.candidateId===reference.candidateId&&source.variant===reference.variant&&source.expectedPreparationDigest===reference.preparationDigest&&source.expectedReviewDigest===reference.reviewDigest;
}
export function complianceScreenplaySourceMatches(reference:ScreenplayEditorialReference,source:ComplianceLaunchSource):boolean{
  return source.candidateId===reference.candidateId&&source.variant===reference.variant&&source.expectedPreparationDigest===reference.preparationDigest&&source.expectedReviewDigest===reference.reviewDigest;
}
