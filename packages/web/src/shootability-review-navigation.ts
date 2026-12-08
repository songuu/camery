import {z} from 'zod';
import {StableId} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import type {EditorialHeader} from '@camery/ir/editorial-review';
import type {ShootabilityReport} from '@camery/ir/shootability';
import {snapshotJson} from '@camery/methods/json';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const nativeId=StableId.refine(value=>value.length===26),hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const Reference=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,nativeProjectId:nativeId,packageId:nativeId,episodeId:nativeId,snapshotRevision:revision,writeVersion:revision,runId:IntakeIdSchema,runDigest:hash,observedReportDigest:hash,cycle:z.union([z.literal(1),z.literal(2)]),sourceDigest:hash,association:z.literal('episode_id_only'),nativeVersionProof:z.literal('not_loaded')});
export type ShootabilityReviewReference=z.infer<typeof Reference>;
export function captureShootabilityReviewReference(input:unknown):ShootabilityReviewReference{
  try{const value=Reference.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
/** An episode association is a discovery aid; a native snapshot and a writing-record digest are different evidence. */
export function shootabilityReviewReference(report:ShootabilityReport,header:EditorialHeader,cycle:1|2,binding:{tenantId:string;projectKey:string;subjectId:string}):ShootabilityReviewReference|null{
  if(report.scope.kind!=='episode'||report.source.projectKey!==binding.projectKey||header.kind!=='quality'||header.tenantId!==binding.tenantId||header.projectKey!==binding.projectKey)return null;
  const sources=header.sources.filter(source=>source.cycle===cycle&&source.kind==='screenplay'&&source.objectId===(report.scope.kind==='episode'?report.scope.episodeId:''));if(sources.length!==1)return null;
  const parsed=Reference.safeParse({version:1,...binding,nativeProjectId:report.source.projectId,packageId:report.source.packageId,episodeId:report.scope.episodeId,snapshotRevision:report.source.snapshotRevision,writeVersion:report.source.writeVersion,runId:header.runId,runDigest:header.runDigest,observedReportDigest:header.reportDigest,cycle,sourceDigest:sources[0]!.digest,association:'episode_id_only',nativeVersionProof:'not_loaded'});
  if(!parsed.success)return null;freezeScreenplayPreparation(parsed.data);return parsed.data;
}
export function shootabilityReviewMatches(reference:ShootabilityReviewReference,header:EditorialHeader):boolean{
  return header.kind==='quality'&&header.tenantId===reference.tenantId&&header.projectKey===reference.projectKey&&header.runId===reference.runId&&header.runDigest===reference.runDigest&&header.sources.filter(source=>source.cycle===reference.cycle&&source.kind==='screenplay'&&source.objectId===reference.episodeId&&source.digest===reference.sourceDigest).length===1;
}
