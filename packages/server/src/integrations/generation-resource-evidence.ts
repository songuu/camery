import type {PoolClient} from 'pg';
import type {decodeBudgetAllocation} from '@camery/agents/node';
import {GenerationResourceEvidenceSchema} from '@camery/ir/generation-resource-evidence';
import {GENERATION_JOB_BYTES,type GenerationJob,type GenerationProgress,type GenerationPreparation} from '@camery/ir/integration-generation';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture,generationDigest,GenerationError} from './generation-data.js';
import {generationScopeValues} from './generation-store.js';

type Allocation=ReturnType<typeof decodeBudgetAllocation>;
type Permit={tenant_id:string;project_id:string;subject_id:string;generation_id:string;task_id:string;operation_id:string;connection_id:string;physical_digest:string;binding_digest:string;maximum_concurrent_jobs:number;state:string;release_digest:string|null};
const corrupt=(context:string):never=>{throw new GenerationError('STORAGE_FAILED','original resource evidence '+context);};
/** Same read-only transaction as the job, progress and actual allocation. Never frees a slot or settles money. */
export async function readGenerationResourceEvidence(client:Pick<PoolClient,'query'>,job:GenerationJob,connection:GenerationPreparation['command']['connection'],progress:GenerationProgress|null,allocation:Allocation|null,settlementDigest:string|null){
  let zeroProof:string|null=null;const confirmation=allocation?.confirmation;
  if(confirmation&&confirmation.actual.steps===0&&confirmation.actual.tokens===0&&confirmation.actual.costMicros===0&&confirmation.receiptId==='generation-zero-'+job.generationId){
    const external=await client.query<{step_key:string;kind:string;status:string;output:unknown}>("SELECT step_key,kind,status,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND kind='external'",[job.scope.tenantId,job.plannedTaskId]),records=await client.query<{record:unknown;record_digest:string}>('SELECT record,record_digest FROM camery_integrations.operation_progress WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND operation_id=$4',[...generationScopeValues(job.scope),job.operationId]);
    const proven=external.rows.length===0&&records.rows.length===0&&progress===null||external.rows.length===1&&external.rows[0]!.step_key==='generation.submit'&&external.rows[0]!.status==='completed'&&records.rows.length===1&&progress!==null&&['not_sent','rejected'].includes(progress.state)&&jsonEqual(external.rows[0]!.output,progress)&&jsonEqual(records.rows[0]!.record,progress)&&records.rows[0]!.record_digest===generationDigest(progress,GENERATION_JOB_BYTES);
    if(proven){const sha=generationDigest({generationId:job.generationId,external:external.rows,progress:records.rows},32768);if(sha===confirmation.reference)zeroProof=sha;}
  }
  let settlement:unknown=allocation?{state:'held'}:{state:'not_recorded'};
  if(confirmation){if(!settlementDigest)corrupt('settlement digest missing');settlement={state:'settled',kind:zeroProof?'confirmed_not_sent_zero':'recorded_settlement',actorId:confirmation.actorId,receiptId:confirmation.receiptId,reference:confirmation.reference,digest:settlementDigest,actual:confirmation.actual};}
  const rows=await client.query<Permit>('SELECT tenant_id,project_id,subject_id,generation_id,task_id,operation_id,connection_id,physical_digest,binding_digest,maximum_concurrent_jobs,state,release_digest FROM camery_integrations.provider_permits WHERE tenant_id=$1 AND task_id=$2',[job.scope.tenantId,job.plannedTaskId]);if(rows.rows.length>1)corrupt('duplicate permit');const row=rows.rows[0];let permit:unknown={state:'not_recorded'};
  if(row){if(row.tenant_id!==job.scope.tenantId||row.project_id!==job.scope.projectId||row.subject_id!==job.scope.authorId||row.generation_id!==job.generationId||row.task_id!==job.plannedTaskId||row.operation_id!==job.operationId||row.connection_id!==connection.connectionId||row.binding_digest!==generationDigest(connection,196608))corrupt('permit identity');const namespace=await client.query<{physical_digest:string}>('SELECT physical_digest FROM camery_anchor_casting.provider_connections WHERE tenant_id=$1 AND connection_id=$2',[job.scope.tenantId,row.connection_id]);if(namespace.rows.length!==1||namespace.rows[0]!.physical_digest!==row.physical_digest)corrupt('physical namespace');const binding={connectionId:row.connection_id,bindingDigest:row.binding_digest,maximumConcurrentJobs:row.maximum_concurrent_jobs};
    if(row.state==='held'){if(row.release_digest!==null)corrupt('held release evidence');permit={...binding,state:'held',reason:progress?.state==='unknown'||progress?.state==='sending'?'unknown_remote':progress?.state==='submitted'?'active_remote':progress?'awaiting_cleanup':'before_remote'};}
    else if(row.state==='released'){if(!row.release_digest)corrupt('released digest missing');const terminal=progress&&['not_sent','rejected','remote_succeeded','remote_failed'].includes(progress.state)&&row.release_digest===generationDigest(progress,GENERATION_JOB_BYTES);permit={...binding,state:'released',releaseDigest:row.release_digest,proofKind:terminal?'terminal_progress':zeroProof===row.release_digest?'zero_settlement':'recorded_release'};}
    else corrupt('permit state');
  }
  return generationCapture(GenerationResourceEvidenceSchema,{permit,settlement,meaning:'original_generation_resource_evidence_only'},8192);
}
