import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import type {Lease} from '@camery/durable';
import {stepIdempotencyKey,type Task,type Step,type Json} from '@camery/durable';
import {assertGenerationNotCancelled,cancellationInstalled,readGenerationCancellation} from './generation-cancellation-data.js';
import {StableId} from '@camery/ir';
import {WorkbenchDraftKeySchema,WorkbenchDraftRevisionSchema} from '@camery/ir/workbench-author-types';
import {GenerationScopeSchema,GenerationJobSchema,GenerationProgressSchema,GenerationSubmissionSchema,GenerationObservationSchema,GENERATION_JOB_BYTES,type GenerationProgress,type GenerationSubmission,type GenerationObservation,type GenerationJob} from '@camery/ir/integration-generation';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture,generationDigest,generationTransaction,GenerationError} from './generation-data.js';
import {readGenerationJob,generationTaskInput,generationScopeValues,type PostgresGenerationStore,type GenerationScope} from './generation-store.js';

// oxlint-disable-next-line eslint/no-control-regex -- Lease owner identifiers cannot contain control characters.
const LeaseSchema=z.strictObject({tenantId:WorkbenchDraftKeySchema,taskId:StableId,owner:z.string().min(1).max(200).refine(value=>value.trim().length>0&&!/[\u0000-\u001f\u007f]/.test(value)),fence:z.int().min(1).max(2147483647)});
const EventKey=z.string().regex(/^generation\.(?:submit\.receipt|observe\.(?:0|[1-9][0-9]{0,2}))$(?![\s\S])/);
export const GENERATION_SUBMISSION_RECEIPT_KEY='generation.submit.receipt';
type Reader=Pick<PoolClient,'query'>;
type ProgressRow={subject_id:string;revision:string;record:unknown;record_digest:string;sending_owner:string;sending_fence:number};
type EventRow={subject_id:string;command_digest:string;record:unknown;record_digest:string};

function bind(value:GenerationProgress,job:GenerationJob){if(!jsonEqual(value.scope,job.scope)||value.generationId!==job.generationId||value.operationId!==job.operationId||value.preparationId!==job.preparationId||value.requestDigest!==job.requestDigest||value.taskId!==job.plannedTaskId)throw new GenerationError('STORAGE_FAILED','execution progress original job binding');return value;}
function decode(row:Pick<EventRow,'subject_id'|'record'|'record_digest'>,job:GenerationJob){try{const value=generationCapture(GenerationProgressSchema,row.record,GENERATION_JOB_BYTES);if(row.subject_id!==job.scope.authorId||generationDigest(value,GENERATION_JOB_BYTES)!==row.record_digest)throw new Error('record');return bind(value,job);}catch{throw new GenerationError('STORAGE_FAILED','complete stored execution progress');}}
async function progress(client:Reader,job:GenerationJob){const result=await client.query<ProgressRow>('SELECT subject_id,revision::text,record,record_digest,sending_owner,sending_fence FROM camery_integrations.operation_progress WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND operation_id=$4',[...generationScopeValues(job.scope),job.operationId]);if(result.rows.length>1)throw new GenerationError('STORAGE_FAILED','duplicate execution progress');const row=result.rows[0];if(!row)return null;const value=decode(row,job);if(value.revision!==row.revision)throw new GenerationError('STORAGE_FAILED','execution revision binding');return {value,row};}
async function event(client:Reader,job:GenerationJob,key:string){const result=await client.query<EventRow>('SELECT subject_id,command_digest,record,record_digest FROM camery_integrations.operation_events WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND operation_id=$4 AND event_key=$5',[...generationScopeValues(job.scope),job.operationId,key]);if(result.rows.length>1)throw new GenerationError('STORAGE_FAILED','duplicate execution event');const row=result.rows[0];return row?{value:decode(row,job),commandDigest:row.command_digest}:null;}
/** Reuse the stored progress codec inside the observer's read-only database snapshot. */
export async function readGenerationProgressInTransaction(client:Reader,job:GenerationJob){return (await progress(client,job))?.value??null;}
export async function readGenerationSubmissionEventInTransaction(client:Reader,job:GenerationJob){return (await event(client,job,GENERATION_SUBMISSION_RECEIPT_KEY))?.value??null;}
async function saveEvent(client:PoolClient,job:GenerationJob,key:string,commandDigest:string,value:GenerationProgress){await client.query('INSERT INTO camery_integrations.operation_events(tenant_id,project_id,subject_id,operation_id,event_key,command_digest,record,record_digest) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)',[...generationScopeValues(job.scope),job.operationId,key,commandDigest,JSON.stringify(value),generationDigest(value,GENERATION_JOB_BYTES)]);}
async function update(client:PoolClient,job:GenerationJob,prior:GenerationProgress,value:GenerationProgress){const result=await client.query('UPDATE camery_integrations.operation_progress SET revision=$5::bigint,record=$6::jsonb,record_digest=$7 WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND operation_id=$4 AND revision=$8::bigint RETURNING operation_id',[...generationScopeValues(job.scope),job.operationId,value.revision,JSON.stringify(value),generationDigest(value,GENERATION_JOB_BYTES),prior.revision]);if(result.rows.length!==1)throw new GenerationError('CONFLICT','execution revision changed');}

/** Same-database state transitions, fenced by the actual durable claim. No network calls or automatic resubmission. */
export class PostgresGenerationExecutionStore{
  constructor(private readonly pool:Pool,private readonly ledger:Pick<PostgresGenerationStore,'readJob'|'readPreparation'|'readOperation'>){}
  async continueCancelledObservation(job:GenerationJob){return await cancellationInstalled(this.pool)&&(await readGenerationCancellation(this.pool,job))?.disposition==='requested_remote_unconfirmed';}
  /** Internal resource composition; preserve job→task locks and post-lock/post-write lease clock checks. */
  withLease<T>(scope:GenerationScope,id:string,lease:Readonly<Lease>,run:(client:PoolClient,job:GenerationJob)=>Promise<T>){return this.mutate(scope,id,lease,(client,job)=>run(client,job));}
  private scope(input:GenerationScope){return generationCapture(GenerationScopeSchema,input,4096);}
  private async job(client:Reader,scope:GenerationScope,id:string){const value=await readGenerationJob(client,scope,id);if(!value)throw new GenerationError('NOT_FOUND','owned generation execution');return value;}
  async load(input:GenerationScope,idInput:string){
    const scope=this.scope(input),id=generationCapture(StableId,idInput,128),job=await this.ledger.readJob(scope,id);if(!job)throw new GenerationError('NOT_FOUND','owned generation execution');
    const [prepared,operation]=await Promise.all([this.ledger.readPreparation(scope,job.preparationId),this.ledger.readOperation(scope,job.operationId)]);
    if(!prepared||!operation||!jsonEqual(prepared.scope,scope)||!jsonEqual(operation.scope,scope)||operation.generationId!==job.generationId||operation.preparationId!==job.preparationId||prepared.preparationId!==job.preparationId||operation.operationId!==job.operationId||prepared.requestDigest!==job.requestDigest||operation.requestDigest!==job.requestDigest||!jsonEqual(operation.connection,prepared.input.connection))throw new GenerationError('STORAGE_FAILED','complete original execution frame');return {job,prepared,operation};
  }
  async read(input:GenerationScope,idInput:string){const scope=this.scope(input),id=generationCapture(StableId,idInput,128);try{const job=await this.job(this.pool,scope,id),current=await progress(this.pool,job);return {contractVersion:1 as const,scope,generationId:job.generationId,operationId:job.operationId,preparationId:job.preparationId,requestDigest:job.requestDigest,taskId:job.plannedTaskId,progress:current?.value??null,meaning:'generation_progress_read_only' as const};}catch(problem){if(problem instanceof GenerationError)throw problem;throw new GenerationError('STORAGE_FAILED','read generation execution progress');}}
  async readEvent(input:GenerationScope,idInput:string,keyInput:string){const scope=this.scope(input),id=generationCapture(StableId,idInput,128),key=generationCapture(EventKey,keyInput,256);try{return (await event(this.pool,await this.job(this.pool,scope,id),key))?.value??null;}catch(problem){if(problem instanceof GenerationError)throw problem;throw new GenerationError('STORAGE_FAILED','read original execution event');}}
  private mutate<T>(input:GenerationScope,idInput:string,leaseInput:Readonly<Lease>,run:(client:PoolClient,job:GenerationJob,lease:Lease)=>Promise<T>){
    const scope=this.scope(input),id=generationCapture(StableId,idInput,128),lease=generationCapture(LeaseSchema,leaseInput,1024);
    return generationTransaction(this.pool,'camery_integrations:execution:'+generationDigest({scope,id},8192),async client=>{
      // Match relay acknowledgement order (job before its task FK). An eagerly claimed task may bind its own original before relay acknowledgement arrives.
      await client.query('SELECT generation_id FROM camery_integrations.generation_jobs WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND generation_id=$4 FOR UPDATE',[...generationScopeValues(scope),id]);
      let job=await this.job(client,scope,id);if(lease.tenantId!==scope.tenantId||lease.taskId!==job.plannedTaskId||job.boundTaskId!==null&&job.boundTaskId!==lease.taskId)throw new GenerationError('FENCE_LOST','actual bound durable execution identity');
      const locked=await client.query('SELECT task_id FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2 FOR UPDATE',[lease.tenantId,lease.taskId]);if(locked.rows.length!==1)throw new GenerationError('FENCE_LOST','original durable execution row');
      // A lock wait may outlive the lease without changing the task tuple. Read the database clock only after acquiring the row lock, and again after writes.
      const live=async()=>{const held=await client.query(`SELECT task_id FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2 AND owner=$3 AND fence=$4 AND status='running' AND lease_until>clock_timestamp() AND workflow=$5 AND version=$6 AND max_attempts=$7 AND input=$8::jsonb`,[lease.tenantId,lease.taskId,lease.owner,lease.fence,job.workflow.name,job.workflow.version,job.workflow.maxAttempts,JSON.stringify(generationTaskInput(job))]);if(held.rows.length!==1)throw new GenerationError('FENCE_LOST','active original durable execution lease');};
      await live();
      if(job.boundTaskId===null){const next=generationCapture(GenerationJobSchema,{...job,boundTaskId:lease.taskId},GENERATION_JOB_BYTES),bound=await client.query('UPDATE camery_integrations.generation_jobs SET bound_task_id=$5,record=$6::jsonb,record_digest=$7 WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND generation_id=$4 AND bound_task_id IS NULL RETURNING generation_id',[...generationScopeValues(scope),id,lease.taskId,JSON.stringify(next),generationDigest(next,GENERATION_JOB_BYTES)]);if(bound.rows.length!==1)throw new GenerationError('CONFLICT','original eager durable task binding');job=next;}
      const value=await run(client,job,lease);await live();return value;
    });
  }
  private async at(client:PoolClient){const result=await client.query<{at:string}>(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at`);return generationCapture(z.iso.datetime({precision:3}),result.rows[0]?.at,128);}
  private next(prior:GenerationProgress,patch:Pick<GenerationProgress,'state'|'remoteId'|'reason'>,at:string){const revision=BigInt(prior.revision)+1n;if(revision>9223372036854775807n)throw new GenerationError('CONFLICT','execution revision exhausted');return generationCapture(GenerationProgressSchema,{...prior,...patch,revision:String(revision),updatedAt:at},GENERATION_JOB_BYTES);}
  beginSubmission(input:GenerationScope,id:string,lease:Readonly<Lease>){return this.mutate(input,id,lease,async(client,job,held)=>{
    const prior=await progress(client,job);if(prior)return {created:false,value:prior.value};
    await assertGenerationNotCancelled(client,job);
    const value=generationCapture(GenerationProgressSchema,{contractVersion:1,scope:job.scope,generationId:job.generationId,operationId:job.operationId,preparationId:job.preparationId,requestDigest:job.requestDigest,taskId:job.plannedTaskId,revision:'1',state:'sending',remoteId:null,reason:null,updatedAt:await this.at(client),meaning:'generation_execution_progress_only'},GENERATION_JOB_BYTES);
    await client.query('INSERT INTO camery_integrations.operation_progress(tenant_id,project_id,subject_id,operation_id,revision,sending_owner,sending_fence,record,record_digest) VALUES($1,$2,$3,$4,1,$5,$6,$7::jsonb,$8)',[...generationScopeValues(job.scope),job.operationId,held.owner,held.fence,JSON.stringify(value),generationDigest(value,GENERATION_JOB_BYTES)]);return {created:true,value};
  });}
  assertSending(input:GenerationScope,id:string,lease:Readonly<Lease>){return this.mutate(input,id,lease,async(client,job,held)=>{await assertGenerationNotCancelled(client,job);const current=await progress(client,job);if(!current||current.value.state!=='sending'||current.row.sending_owner!==held.owner||current.row.sending_fence!==held.fence)throw new GenerationError('FENCE_LOST','original sending claim');});}
  /** Caller holds job then durable task locks. Absence of the mandatory sending marker proves no provider call began. */
  async proveUnsentCancellation(client:PoolClient,job:GenerationJob,task:Task,external:Step[],key:string):Promise<{key:string;output:Json}|null>{
    if(task.tenantId!==job.scope.tenantId||task.taskId!==job.plannedTaskId||task.workflow!==job.workflow.name||task.version!==job.workflow.version||task.maxAttempts!==job.workflow.maxAttempts||!jsonEqual(task.input,generationTaskInput(job))||await progress(client,job)||await event(client,job,GENERATION_SUBMISSION_RECEIPT_KEY))throw new GenerationError('CONFLICT','original cancellation cannot prove no sending marker');
    if(!external.length)return null;const step=external[0]!,input=generationTaskInput(job);if(external.length!==1||task.fence<1||step.key!=='generation.submit'||step.kind!=='external'||!['running','unknown','failed'].includes(step.status)||!jsonEqual(step.input,input)||step.fingerprint!==generationDigest({kind:'external',input},16384)||step.idempotencyKey!==stepIdempotencyKey({tenantId:task.tenantId,taskId:task.taskId},step.key))throw new GenerationError('CONFLICT','original unsent cancellation step binding');
    const result={kind:'not_sent',reason:'CANCELLED_BEFORE_SUBMISSION'},value=generationCapture(GenerationProgressSchema,{contractVersion:1,scope:job.scope,generationId:job.generationId,operationId:job.operationId,preparationId:job.preparationId,requestDigest:job.requestDigest,taskId:job.plannedTaskId,revision:'1',state:'not_sent',remoteId:null,reason:result.reason,updatedAt:await this.at(client),meaning:'generation_execution_progress_only'},GENERATION_JOB_BYTES);
    await client.query('INSERT INTO camery_integrations.operation_progress(tenant_id,project_id,subject_id,operation_id,revision,sending_owner,sending_fence,record,record_digest) VALUES($1,$2,$3,$4,1,$5,$6,$7::jsonb,$8)',[...generationScopeValues(job.scope),job.operationId,'cancel_'+generationDigest({scope:job.scope,key},4096),task.fence,JSON.stringify(value),generationDigest(value,GENERATION_JOB_BYTES)]);await saveEvent(client,job,GENERATION_SUBMISSION_RECEIPT_KEY,generationDigest(result,2048),value);return {key:step.key,output:JSON.parse(JSON.stringify(value)) as Json};
  }
  recordSubmission(input:GenerationScope,id:string,lease:Readonly<Lease>,resultInput:GenerationSubmission){
    const result=generationCapture(GenerationSubmissionSchema,resultInput,2048),commandDigest=generationDigest(result,2048);
    return this.mutate(input,id,lease,async(client,job,held)=>{
      const old=await event(client,job,GENERATION_SUBMISSION_RECEIPT_KEY);if(old){if(old.commandDigest!==commandDigest)throw new GenerationError('CONFLICT','original submission receipt changed');return old.value;}
      const current=await progress(client,job);if(!current||current.value.state!=='sending')throw new GenerationError('CONFLICT','submission requires original sending state');
      const sameClaim=current.row.sending_owner===held.owner&&current.row.sending_fence===held.fence;
      if(!sameClaim&&!(result.kind==='unknown'&&result.remoteId===null&&result.reason==='RECOVERY_MISSING_RECEIPT'))throw new GenerationError('FENCE_LOST','submission result from another durable claim');
      const patch:Pick<GenerationProgress,'state'|'remoteId'|'reason'>=result.kind==='accepted'?{state:result.state==='remote_succeeded'?'remote_succeeded':result.state==='failed'?'remote_failed':'submitted',remoteId:result.remoteId,reason:null}:result.kind==='unknown'?{state:'unknown',remoteId:result.remoteId,reason:result.reason}:{state:result.kind,remoteId:null,reason:result.reason};
      const value=this.next(current.value,patch,await this.at(client));await update(client,job,current.value,value);await saveEvent(client,job,GENERATION_SUBMISSION_RECEIPT_KEY,commandDigest,value);return value;
    });
  }
  assertObserving(input:GenerationScope,id:string,lease:Readonly<Lease>,remoteId:string){return this.mutate(input,id,lease,async(client,job)=>{const current=await progress(client,job);if(!current||current.value.remoteId!==remoteId||!['submitted','unknown'].includes(current.value.state))throw new GenerationError('CONFLICT','observation requires original active remote identity');});}
  recordObservation(input:GenerationScope,id:string,lease:Readonly<Lease>,keyInput:string,expectedInput:string,observationInput:GenerationObservation){
    const key=generationCapture(EventKey,keyInput,256),expected=generationCapture(WorkbenchDraftRevisionSchema,expectedInput,128),observation=generationCapture(GenerationObservationSchema,observationInput,1024);if(!key.startsWith('generation.observe.'))throw new GenerationError('INVALID_INPUT','observation event identity');const commandDigest=generationDigest({expected,observation},2048);
    return this.mutate(input,id,lease,async(client,job)=>{
      const old=await event(client,job,key);if(old){if(old.commandDigest!==commandDigest)throw new GenerationError('CONFLICT','original observation event changed');return old.value;}
      const current=await progress(client,job);if(!current||current.value.revision!==expected||current.value.remoteId!==observation.remoteId||!['submitted','unknown'].includes(current.value.state))throw new GenerationError('CONFLICT','observation original revision and remote identity');
      const state=observation.state==='remote_succeeded'?'remote_succeeded':observation.state==='failed'?'remote_failed':observation.state==='unknown'?'unknown':'submitted';
      const value=this.next(current.value,{state,remoteId:observation.remoteId,reason:observation.state==='unknown'?'REMOTE_STATE_UNKNOWN':null},await this.at(client));await update(client,job,current.value,value);await saveEvent(client,job,key,commandDigest,value);return value;
    });
  }
}
