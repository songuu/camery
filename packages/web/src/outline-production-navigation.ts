import {snapshotJson} from '@camery/methods/json';
import {OUTLINE_PRODUCTION_BYTES,OutlineProductionSourceSchema} from '@camery/ir/outline-production';
import type {OutlineProductionSource} from '@camery/ir/outline-production';
import type {ScreenplayProductionSource} from '@camery/ir/screenplay-production-start';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';
import {productionLineageMatches} from '@camery/ir/production-lineage';
import type {UpstreamProductionQuery} from '@camery/ir/production-lineage';

export interface OutlineProductionNavigation{readonly reference:OutlineProductionSource;readonly sequence:number;readonly upstream?:UpstreamProductionQuery}
export function captureOutlineProductionSource(input:unknown):OutlineProductionSource{
  try{const value=OutlineProductionSourceSchema.parse(snapshotJson(input,OUTLINE_PRODUCTION_BYTES));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
/** The native head may advance elsewhere; the exact adopted plan and chosen prefix must remain the same. */
export function outlineProductionSourceMatches(reference:OutlineProductionSource,source:ScreenplayProductionSource,upstream?:UpstreamProductionQuery):boolean{
  return source.tenantId===reference.tenantId&&source.projectKey===reference.projectKey&&source.subjectId===reference.subjectId&&source.nativeProjectId===reference.nativeProjectId&&source.packageId===reference.packageId
    &&source.outline.plan.id===reference.outline.plan.id&&source.outline.plan.version===reference.outline.plan.version&&source.outline.sourceDigest===reference.outline.sourceDigest
    &&productionLineageMatches(upstream,source.upstream)&&(!source.upstream||source.upstream.outlineRunId===reference.run.id&&source.upstream.outlineRunDigest===reference.run.digest&&source.upstream.outlineCandidateDigest===reference.run.candidateDigest&&source.upstream.outlineReviewDigest===reference.run.reviewDigest)
    &&source.plannedEpisodes.length<=reference.plannedEpisodes.length&&source.plannedEpisodes.every((row,index)=>{const expected=reference.plannedEpisodes[index]!;return row.id===expected.id&&row.version===expected.version&&row.number===expected.number&&row.episodePlan.id===expected.episodePlan.id&&row.episodePlan.version===expected.episodePlan.version;});
}
