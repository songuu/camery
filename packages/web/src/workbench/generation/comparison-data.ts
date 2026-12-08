import {z} from 'zod';
import {GenerationScopeSchema} from '@camery/ir/integration-generation';
import {GenerationArchiveSchema,GenerationMediaManifestSchema,generationArchiveMatchesManifest} from '@camery/ir/generation-media';
import {GenerationTaskSnapshotSchema} from '@camery/ir/generation-tasks';
import {GenerationCandidateReviewSchema} from '@camery/ir/generation-candidate-review';
import {WorkbenchDraftHashSchema} from '@camery/ir/workbench-author-types';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from '../../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {checkGenerationTaskSnapshot} from './generation-task-data.js';
import {checkGenerationReview} from './review-data.js';

export const GENERATION_COMPARISON_BYTES=786432;
const Review=z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('unavailable')}),
  z.strictObject({state:z.literal('unreviewed')}),
  z.strictObject({state:z.literal('reviewed'),review:GenerationCandidateReviewSchema})
]);
export const GenerationComparisonObservationSchema=z.strictObject({archive:GenerationArchiveSchema,manifest:GenerationMediaManifestSchema,task:GenerationTaskSnapshotSchema,review:Review,readAt:z.iso.datetime({precision:3})});
export type GenerationComparisonObservation=z.infer<typeof GenerationComparisonObservationSchema>;
const ReportBody=z.strictObject({schema:z.literal('camery.image-comparison/local-v1'),scope:GenerationScopeSchema,observations:z.array(z.strictObject({side:z.enum(['A','B']),observation:GenerationComparisonObservationSchema})).min(1).max(2),meaning:z.literal('historical_image_comparison_only')});
const Report=ReportBody.extend({digest:WorkbenchDraftHashSchema});
export type GenerationComparisonReport=z.infer<typeof Report>;

/** These are observations from separate reads, never a coherent write baseline or a source of authority. */
export async function checkGenerationComparisonObservation(input:unknown):Promise<GenerationComparisonObservation>{
  try{
    const value=GenerationComparisonObservationSchema.parse(snapshotJson(input,GENERATION_COMPARISON_BYTES,262144)),{archive,manifest}=value;
    for(const record of [archive,manifest]){const {digest,...body}=record;if(digest!==await screenplayPreparationHash(body))throw new Error();}
    const task=await checkGenerationTaskSnapshot(value.task),{job,preparation}=task;
    if(!generationArchiveMatchesManifest(archive,manifest)||!jsonEqual(archive.scope,task.scope)||archive.generationId!==job.generationId||archive.operationId!==job.operationId||archive.preparationId!==job.preparationId||archive.requestDigest!==job.requestDigest||archive.remoteId!==task.progress?.remoteId||archive.seed!==preparation.command.seed||!jsonEqual(archive.mode,{id:preparation.command.connection.mode.id,digest:preparation.command.connection.mode.digest})||archive.connectionDigest!==await screenplayPreparationHash(preparation.command.connection)||task.archive.manifestDigest!==manifest.digest||task.archive.expected!==manifest.files.length||task.archive.archived<1)throw new Error();
    if(value.review.state==='reviewed'){const review=await checkGenerationReview(value.review.review);if(!jsonEqual(review.scope,archive.scope)||review.command.generationId!==archive.generationId||review.command.candidateId!==archive.candidateId||review.command.archiveDigest!==archive.digest||review.manifestDigest!==manifest.digest)throw new Error();}
    freezeScreenplayPreparation(value);return value;
  }catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
}
export async function captureGenerationComparison(scope:z.infer<typeof GenerationScopeSchema>,observations:GenerationComparisonReport['observations']):Promise<GenerationComparisonReport>{
  try{const body=ReportBody.parse(snapshotJson({schema:'camery.image-comparison/local-v1',scope,observations,meaning:'historical_image_comparison_only'},GENERATION_COMPARISON_BYTES-128,262144));for(const {observation} of body.observations){await checkGenerationComparisonObservation(observation);if(!jsonEqual(observation.archive.scope,body.scope))throw new Error();}if(new Set(body.observations.map(value=>value.observation.archive.digest)).size!==body.observations.length||new Set(body.observations.map(value=>value.side)).size!==body.observations.length)throw new Error();const result={...body,digest:await screenplayPreparationHash(body)};freezeScreenplayPreparation(result);return result;}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
export async function readGenerationComparison(file:File):Promise<GenerationComparisonReport>{
  if(file.size>GENERATION_COMPARISON_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>GENERATION_COMPARISON_BYTES)throw new ApiError('INPUT_LIMIT');
  let parsed:z.infer<typeof Report>;try{parsed=Report.parse(snapshotJson(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),GENERATION_COMPARISON_BYTES,262144));}catch{throw new ApiError('INVALID_REQUEST');}
  const {digest,...body}=parsed;if(digest!==await screenplayPreparationHash(body))throw new ApiError('BAD_RESPONSE');const value=await captureGenerationComparison(body.scope,body.observations);if(value.digest!==digest)throw new ApiError('BAD_RESPONSE');return value;
}
export function exportGenerationComparison(value:GenerationComparisonReport){const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='image-comparison-'+value.observations[0]!.observation.archive.generationId+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
