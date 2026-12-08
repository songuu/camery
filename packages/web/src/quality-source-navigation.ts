import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import type {QualityLaunchSource,QualityLaunchSourceQuery} from '@camery/ir/quality-launch';
import type {OutlineRunView,OutlineStatus} from '@camery/script/outline/http';
import {snapshotJson} from '@camery/methods/json';
import {ScreenplayEditorialReferenceSchema,qualityScreenplaySourceMatches} from './screenplay-editorial-navigation.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const OutlineReference=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,runId:IntakeIdSchema,variant:z.enum(['candidate','reviewed']),runDigest:hash,candidateDigest:hash,reviewDigest:hash.nullable(),sourceStatus:z.literal('observed_outline_record')}).refine(value=>(value.variant==='candidate')===(value.reviewDigest===null));
const QualityReference=z.union([ScreenplayEditorialReferenceSchema,OutlineReference]);
export type OutlineQualityReference=z.infer<typeof OutlineReference>;
export type QualitySourceReference=z.infer<typeof QualityReference>;
export interface QualitySourceNavigation{readonly reference:QualitySourceReference;readonly sequence:number}
export function captureQualitySourceReference(input:unknown):QualitySourceReference{
  try{const value=QualityReference.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
/** Outline public records have no tenant/project fields; those come from the same SDK request binding. */
export function outlineQualityReference(view:OutlineRunView|null,status:OutlineStatus|null,binding:{tenantId:string;projectKey:string;subjectId:string},variant:'candidate'|'reviewed'):OutlineQualityReference|null{
  if(!view||!status||!view.candidate||view.sourceChanged||status.sourceChanged||view.runId!==status.runId||view.runDigest!==status.runDigest||view.candidateDigest!==status.candidateDigest||view.reviewStatus!==status.reviewStatus||view.candidate.digest!==view.candidateDigest)return null;
  const review=view.review;
  if((review?.status??null)!==view.reviewStatus||review&&review.candidateDigest!==view.candidate.digest)return null;
  if(variant==='candidate'&&review!==null||variant==='reviewed'&&review?.status!=='reviewed')return null;
  const result=OutlineReference.safeParse({version:1,...binding,runId:view.runId,variant,runDigest:view.runDigest,candidateDigest:view.candidate.digest,reviewDigest:variant==='reviewed'?review!.digest:null,sourceStatus:'observed_outline_record'});
  if(!result.success)return null;freezeScreenplayPreparation(result.data);return result.data;
}
export function qualityReferenceQuery(reference:QualitySourceReference):QualityLaunchSourceQuery{
  return reference.sourceStatus==='observed_outline_record'?{kind:'outline',objectId:reference.runId,variant:reference.variant}:{kind:'screenplay',objectId:reference.candidateId,variant:reference.variant};
}
export function qualitySourceReferenceMatches(reference:QualitySourceReference,source:QualityLaunchSource):boolean{
  return reference.sourceStatus==='observed_outline_record'
    ?source.kind==='outline'&&source.runId===reference.runId&&source.variant===reference.variant&&source.expectedRunDigest===reference.runDigest&&source.expectedCandidateDigest===reference.candidateDigest&&source.expectedReviewDigest===reference.reviewDigest
    :qualityScreenplaySourceMatches(reference,source);
}
