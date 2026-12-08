import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {StableId} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ScreenplayProductionRecordSchema} from '@camery/ir/screenplay-production';
import type {SharedCandidateDetail} from '@camery/ir/shared-candidates';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),nativeId=StableId.refine(value=>value.length===26);
export const ScreenplayProductionNativeReferenceSchema=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,productionId:IntakeIdSchema,intentDigest:hash,productionRecordDigest:hash,nativeProjectId:nativeId,episodeId:nativeId,episodeNumber:z.int().min(1).max(100),nativeCandidateId:nativeId,screenplayCandidateId:IntakeIdSchema,runId:IntakeIdSchema,preparationDigest:hash,reviewDigest:hash,sourceStatus:z.literal('observed_native_binding')});
export type ScreenplayProductionNativeReference=z.infer<typeof ScreenplayProductionNativeReferenceSchema>;
export interface ScreenplayProductionNativeNavigation{readonly reference:ScreenplayProductionNativeReference;readonly sequence:number}

export function captureProductionNativeReference(input:unknown):ScreenplayProductionNativeReference{
  try{const value=ScreenplayProductionNativeReferenceSchema.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
/** The observed native changeId is a different address from the original screenplay preparation candidateId. */
export function productionNativeReference(input:unknown,episodeId:string):ScreenplayProductionNativeReference{
  let record:z.infer<typeof ScreenplayProductionRecordSchema>;try{record=ScreenplayProductionRecordSchema.parse(snapshotJson(input,262144,65536));}catch{throw new ApiError('BAD_RESPONSE');}
  const row=record.episodes.find(episode=>episode.episodeId===episodeId);if(!row?.changeId||!row.preparationDigest||!row.reviewDigest)throw new ApiError('INVALID_REQUEST');
  return captureProductionNativeReference({version:1,tenantId:record.tenantId,projectKey:record.projectKey,subjectId:record.subjectId,productionId:record.productionId,intentDigest:record.intentDigest,productionRecordDigest:record.recordDigest,nativeProjectId:record.nativeProjectId,episodeId:row.episodeId,episodeNumber:row.number,nativeCandidateId:row.changeId,screenplayCandidateId:row.candidateId,runId:row.runId,preparationDigest:row.preparationDigest,reviewDigest:row.reviewDigest,sourceStatus:'observed_native_binding'});
}
/** Current detail comes from its own native source application; navigation cannot establish adoption or ledger readiness. */
export function productionNativeDetailMatches(reference:ScreenplayProductionNativeReference,detail:SharedCandidateDetail):boolean{
  return detail.projectKey===reference.projectKey&&detail.projectId===reference.nativeProjectId&&detail.candidateId===reference.nativeCandidateId&&detail.managed
    &&detail.source.kind==='screenplay'&&detail.source.sourceKey===reference.screenplayCandidateId&&detail.source.runId===reference.runId
    &&detail.atomicScope?.unit==='episode'&&detail.atomicScope.scope.kind==='episode'&&detail.atomicScope.scope.id===reference.episodeId;
}
