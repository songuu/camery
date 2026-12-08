import type {PoolClient} from 'pg';
import {GenerationCancellationRecordSchema,GENERATION_CANCEL_RESULT_BYTES,projectGenerationCancellation,type GenerationCancellationRecord} from '@camery/ir/generation-cancellation';
import type {GenerationJob} from '@camery/ir/integration-generation';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture,generationDigest,GenerationError} from './generation-data.js';
import {generationScopeValues} from './generation-store.js';

type Reader=Pick<PoolClient,'query'>;
export async function cancellationInstalled(client:Reader){return (await client.query('SELECT version FROM camery_integrations.migrations WHERE version=7')).rows.length===1;}
export async function readGenerationCancellation(client:Reader,job:GenerationJob):Promise<GenerationCancellationRecord|null>{
  const rows=await client.query<{record:unknown;record_digest:string}>('SELECT record,record_digest FROM camery_integrations.generation_cancellations WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND generation_id=$4',[...generationScopeValues(job.scope),job.generationId]);if(rows.rows.length>1)throw new GenerationError('STORAGE_FAILED','duplicate original cancellation');const row=rows.rows[0];if(!row)return null;const value=generationCapture(GenerationCancellationRecordSchema,row.record,GENERATION_CANCEL_RESULT_BYTES);
  if(!jsonEqual(value.scope,job.scope)||value.command.generationId!==job.generationId||value.command.operationId!==job.operationId||value.command.requestDigest!==job.requestDigest||value.commandDigest!==generationDigest({scope:job.scope,command:value.command},8192)||generationDigest(value,GENERATION_CANCEL_RESULT_BYTES)!==row.record_digest)throw new GenerationError('STORAGE_FAILED','original cancellation binding');return value;
}
export const generationCancellationView=projectGenerationCancellation;
/** Must run under the original job/task claim, immediately before a possible provider submission. */
export async function assertGenerationNotCancelled(client:Reader,job:GenerationJob){if(await cancellationInstalled(client)&&await readGenerationCancellation(client,job))throw new GenerationError('CONFLICT','original cancellation blocks a new provider submission');}
