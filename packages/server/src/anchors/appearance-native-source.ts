import type {PoolClient} from 'pg';
import {AppearanceNativePrepareCommandSchema,APPEARANCE_NATIVE_COMMAND_BYTES,type AppearanceNativePrepareCommand} from '@camery/ir/appearance-native-prepare';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {readAppearanceReviewInTransaction} from './appearance-review-store.js';
import {appearanceReviewDigest as hash,createAppearanceReviewRecord} from './appearance-review-record.js';
import {readAppearanceRecognitionRunInTransaction} from './appearance-recognition-store.js';
import {appearanceRecognitionReferenceKey,captureAppearanceRecognitionResult} from './appearance-recognition-result.js';

/** Human review sealed a completed original. These immutable rows are read without task locks at native adoption. */
export async function readReviewedAppearanceOrigin(client:PoolClient,input:AppearanceNativePrepareCommand){
  const command=captureProjectCommand(AppearanceNativePrepareCommandSchema,input,'appearance native original source command',APPEARANCE_NATIVE_COMMAND_BYTES),reference=command.reference,key=appearanceRecognitionReferenceKey(reference),review=await readAppearanceReviewInTransaction(client,{reference,reviewId:command.reviewId});
  if(!review)throw new ProjectApplicationError('NOT_FOUND','appearance native original human review');
  if(review.receipt.reviewDigest!==command.expectedReviewDigest||review.review.plan.state!=='reviewed'||review.review.plan.variants.length===0)throw new ProjectApplicationError('CONFLICT','appearance native requires complete nonempty original human plan');
  const run=await readAppearanceRecognitionRunInTransaction(client,key);if(!run||hash(run.receipt.reference)!==hash(reference))throw new ProjectApplicationError('NOT_FOUND','appearance native exact original run');
  const results=await client.query<{run_digest:string;task_id:string;source_digest:string;generated_digest:string;record:unknown}>('SELECT run_digest,task_id,source_digest,generated_digest,record FROM camery_appearance.recognition_results WHERE tenant_id=$1 AND project_key=$2 AND run_id=$3',[key.tenantId,key.projectKey,key.runId]);
  if(results.rows.length!==1)throw new ProjectApplicationError('NOT_FOUND','appearance native actual original result');const row=results.rows[0]!,candidate=captureAppearanceRecognitionResult(run,row.record);
  if(row.run_digest!==reference.runDigest||row.task_id!==run.receipt.task.id||row.source_digest!==candidate.source.digest||row.generated_digest!==candidate.digest||candidate.digest!==review.receipt.generatedDigest)throw new ProjectApplicationError('CONFLICT','appearance native actual immutable result metadata');
  const rebuilt=createAppearanceReviewRecord(run,candidate,review.review.command,review.review.createdAt);if(rebuilt.recordDigest!==review.recordDigest)throw new ProjectApplicationError('CONFLICT','appearance native full human plan and original result');return {run,candidate,review};
}
