import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {stepIdempotencyKey} from '@camery/durable';
import {VoiceCastingPreparationSchema,VOICE_CASTING_PLAN_BYTES} from '@camery/ir/voice-casting';
import {VoiceCastingTaskReferenceSchema} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureVoiceCastingLaunch,voiceCastingTaskId} from './voice-casting-launch-record.js';
import {VoiceCastingTerminalSchema} from './voice-casting-output.js';
import {readCastingProviderCapacity} from './casting-provider-capacity.js';
import {VoiceCastingConnectionBindingSchema,VoiceCastingPermitSchema,VoiceCastingPermitReleaseSchema,VoiceCastingSubmissionSchema,type VoiceCastingConnectionBinding,type VoiceCastingPermit,type VoiceCastingReleaseEvidence} from './voice-casting-execution.js';

const Name=VoiceCastingPreparationSchema.shape.tenantId,Stable=VoiceCastingPreparationSchema.shape.preparationId,Hash=VoiceCastingPreparationSchema.shape.digest;
const Acquire=z.strictObject({binding:VoiceCastingConnectionBindingSchema,taskId:Name,candidateId:Stable});
const Cleanup=z.strictObject({taskId:Name,candidateId:Stable,expectedFence:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),actorId:Name});
export const VoiceCastingUnusedPermitCleanupSchema=VoiceCastingPermitSchema.omit({state:true,digest:true}).extend({state:z.literal('released'),reason:z.literal('no_submit_step'),actorId:Name,expectedFence:z.int().nonnegative(),evidenceDigest:Hash,digest:Hash});
const Released=z.union([VoiceCastingPermitReleaseSchema,VoiceCastingUnusedPermitCleanupSchema]);
type Released=z.infer<typeof Released>;
type PermitRow={tenant_id:string;connection_id:string;project_key:string;preparation_id:string;task_id:string;candidate_id:string;candidate_index:number;permit_id:string;physical_digest:string;binding_digest:string;maximum_concurrent_jobs:number;binding:unknown;held_record:unknown;held_digest:string;state:'held'|'released';release_record:unknown;release_digest:string|null;evidence:unknown;evidence_digest:string|null};
type LockedTask={fence:number;status:string;owner:string|null;lease_until:Date|string|null;live:boolean};
const hash=(input:unknown,bytes=1_048_576)=>projectCommandDigest(input,bytes,'voice permit identity');
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
const parsed=<S extends z.ZodType>(schema:S,input:unknown,bytes=16_384)=>captureProjectCommand(schema,input,'voice permit boundary',bytes);
function fail(code:'CONFLICT'|'STORAGE_FAILED'|'NOT_FOUND'|'SOURCE_POLICY_MISSING',detail:string):never{throw new ProjectApplicationError(code,'voice provider permit '+detail);}
function checked<S extends z.ZodType<{digest:string}>>(schema:S,input:unknown):z.infer<S>{const value=parsed(schema,input),{digest,...body}=value;if(hash(body)!==digest)fail('STORAGE_FAILED','digest');return value;}
function permitId(tenantId:string,taskId:string,candidateId:string,bindingDigest:string){return 'voice-permit-'+hash({tenantId,taskId,candidateId,bindingDigest});}
async function wait(ms:number,signal:AbortSignal):Promise<void>{
  signal.throwIfAborted();await new Promise<void>((resolve,reject)=>{const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);reject(new ProjectApplicationError('CONFLICT','voice provider capacity wait interrupted'));},timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);signal.addEventListener('abort',stop,{once:true});if(signal.aborted)stop();});
}
/** Persistent shared slots. A held record never expires merely because a worker/lease has disappeared. */
export class PostgresVoiceCastingPermits{
  private readonly tenantId:string;
  private readonly pollMs:number;
  constructor(private readonly pool:Pool,tenantId:string,options:{pollMs?:number}={}){this.tenantId=parsed(Name,tenantId,1024);this.pollMs=parsed(z.int().min(50).max(60_000),options.pollMs??1000,1024);}
  private binding(input:unknown):VoiceCastingConnectionBinding{const value=checked(VoiceCastingConnectionBindingSchema,input);if(value.tenantId!==this.tenantId)fail('CONFLICT','tenant');return value;}
  private async task(client:PoolClient,taskId:string,requireLive:boolean):Promise<LockedTask>{
    const result=await client.query<LockedTask>('SELECT fence,status,owner,lease_until,COALESCE(lease_until>clock_timestamp(),false) AS live FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2 FOR UPDATE',[this.tenantId,taskId]),row=result.rows[0];
    if(result.rows.length!==1||!row)fail('NOT_FOUND','task');if(requireLive&&(row.status!=='running'||row.owner===null||row.lease_until===null||row.live!==true))fail('CONFLICT','task is not live');return row;
  }
  private async namespace(client:PoolClient,binding:VoiceCastingConnectionBinding,create:boolean):Promise<void>{
    if(create)await client.query('INSERT INTO camery_anchor_casting.provider_connections(tenant_id,connection_id,physical_digest) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[this.tenantId,binding.connectionId,binding.physicalConnectionDigest]);
    const result=await client.query<{physical_digest:string}>('SELECT physical_digest FROM camery_anchor_casting.provider_connections WHERE tenant_id=$1 AND connection_id=$2 FOR UPDATE',[this.tenantId,binding.connectionId]);
    if(result.rows.length!==1||result.rows[0]!.physical_digest!==binding.physicalConnectionDigest)fail('CONFLICT','immutable physical connection namespace');
  }
  private async original(client:PoolClient,binding:VoiceCastingConnectionBinding,taskId:string,candidateId:string){
    const launches=await client.query<{record:unknown}>('SELECT record FROM camery_voice_casting.launches WHERE tenant_id=$1 AND project_key=$2 AND task_id=$3',[this.tenantId,binding.projectKey,taskId]);
    if(launches.rows.length!==1)fail('NOT_FOUND','original launch');const launch=captureVoiceCastingLaunch(launches.rows[0]!.record),reference=parsed(VoiceCastingTaskReferenceSchema,launch.receipt.reference);
    if(reference.tenantId!==this.tenantId||reference.projectKey!==binding.projectKey||voiceCastingTaskId(reference)!==taskId)fail('STORAGE_FAILED','launch identity');
    const result=await client.query<{record_digest:string;profile_digest:string;preparation:unknown}>("SELECT record_digest,record#>>'{execution,profileDigest}' AS profile_digest,record->'preparation' AS preparation FROM camery_voice_casting.preparations WHERE tenant_id=$1 AND project_key=$2 AND preparation_id=$3",[this.tenantId,binding.projectKey,reference.preparationId]);
    if(result.rows.length!==1)fail('NOT_FOUND','original preparation');const row=result.rows[0]!,p=parsed(VoiceCastingPreparationSchema,row.preparation,VOICE_CASTING_PLAN_BYTES),{digest,...body}=p;
    const index=p.candidates.findIndex(value=>value.id===candidateId),candidate=p.candidates[index];
    if(!candidate||row.record_digest!==reference.recordDigest||row.profile_digest!==binding.profileDigest||hash(body,VOICE_CASTING_PLAN_BYTES)!==digest||digest!==reference.preparationDigest||p.tenantId!==reference.tenantId||p.projectKey!==reference.projectKey||p.subjectId!==reference.subjectId||p.authorId!==reference.authorId||p.source.nativeTenantId!==reference.nativeTenantId||p.source.projectId!==reference.nativeProjectId||p.profile.connectionId!==binding.connectionId||!same(p.profile.mode,binding.mode))fail('CONFLICT','frozen candidate and connection');
    const connection=await client.query<{kind:string;status:string;output:unknown}>("SELECT kind,status,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key='voice.connection'",[this.tenantId,taskId]);
    if(connection.rows.length!==1||connection.rows[0]!.kind!=='replayable'||connection.rows[0]!.status!=='completed'||!same(connection.rows[0]!.output,binding))fail('CONFLICT','journaled physical binding');return {reference,index,candidate,outputNodeId:p.profile.outputNodeId};
  }
  private decode(row:PermitRow){
    const binding=this.binding(row.binding),permit=checked(VoiceCastingPermitSchema,row.held_record);
    if(row.tenant_id!==this.tenantId||row.connection_id!==binding.connectionId||row.project_key!==binding.projectKey||row.physical_digest!==binding.physicalConnectionDigest||row.binding_digest!==binding.digest||row.maximum_concurrent_jobs!==binding.maximumConcurrentJobs||row.permit_id!==permitId(this.tenantId,row.task_id,row.candidate_id,binding.digest)||permit.id!==row.permit_id||permit.taskId!==row.task_id||permit.candidateId!==row.candidate_id||permit.bindingDigest!==binding.digest||row.held_digest!==permit.digest)fail('STORAGE_FAILED','held row identity');
    let released:Released|null=null;
    if(row.state==='released'){
      released=checked(Released,row.release_record);
      if(released.id!==permit.id||released.taskId!==permit.taskId||released.candidateId!==permit.candidateId||released.bindingDigest!==permit.bindingDigest||row.release_digest!==released.digest||row.evidence_digest!==released.evidenceDigest||row.evidence===null||hash(row.evidence)!==released.evidenceDigest)fail('STORAGE_FAILED','release row identity');
    }else if(row.state!=='held'||row.release_record!==null||row.release_digest!==null||row.evidence!==null||row.evidence_digest!==null)fail('STORAGE_FAILED','permit state');
    return {binding,permit,released};
  }
  private async selected(client:PoolClient,taskId:string,candidateId:string):Promise<PermitRow|null>{const result=await client.query<PermitRow>('SELECT * FROM camery_voice_casting.provider_permits WHERE tenant_id=$1 AND task_id=$2 AND candidate_id=$3',[this.tenantId,taskId,candidateId]);if(result.rows.length>1)fail('STORAGE_FAILED','duplicate candidate slot');return result.rows[0]??null;}
  async acquire(input:z.infer<typeof Acquire>,signal:AbortSignal):Promise<VoiceCastingPermit>{
    const request=parsed(Acquire,input),binding=this.binding(request.binding);
    for(;;){
      signal.throwIfAborted();
      const acquired=await projectCommandTransaction(this.pool,'voice provider slot acquire',async client=>{
        await this.task(client,request.taskId,true);signal.throwIfAborted();const original=await this.original(client,binding,request.taskId,request.candidateId);await this.namespace(client,binding,true);signal.throwIfAborted();
        const prior=await this.selected(client,request.taskId,request.candidateId);
        if(prior){const actual=this.decode(prior);if(!same(actual.binding,binding)||prior.preparation_id!==original.reference.preparationId||prior.candidate_index!==original.index||actual.released)fail('CONFLICT','original slot cannot move or resurrect');return actual.permit;}
        const usage=await readCastingProviderCapacity(client,this.tenantId,binding.connectionId),count=usage.count,capacity=Math.min(binding.maximumConcurrentJobs,usage.capacity??binding.maximumConcurrentJobs);
        if(count>=capacity)return null;
        const body={id:permitId(this.tenantId,request.taskId,request.candidateId,binding.digest),taskId:request.taskId,candidateId:request.candidateId,bindingDigest:binding.digest,state:'held' as const},permit=checked(VoiceCastingPermitSchema,{...body,digest:hash(body)});
        signal.throwIfAborted();await client.query('INSERT INTO camery_voice_casting.provider_permits(tenant_id,connection_id,project_key,preparation_id,task_id,candidate_id,candidate_index,permit_id,physical_digest,binding_digest,maximum_concurrent_jobs,binding,held_record,held_digest,state) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,\'held\')',[this.tenantId,binding.connectionId,binding.projectKey,original.reference.preparationId,request.taskId,request.candidateId,original.index,permit.id,binding.physicalConnectionDigest,binding.digest,binding.maximumConcurrentJobs,projectCommandJson(binding,16_384),projectCommandJson(permit,4096),permit.digest]);
        const saved=await this.selected(client,request.taskId,request.candidateId);if(!saved)fail('STORAGE_FAILED','slot acknowledgement');const actual=this.decode(saved);if(!same(actual.permit,permit))fail('STORAGE_FAILED','actual acquired slot');return actual.permit;
      });
      if(acquired)return acquired;await wait(this.pollMs,signal);
    }
  }
  async assertActive(input:VoiceCastingPermit,bindingInput:VoiceCastingConnectionBinding,signal:AbortSignal):Promise<void>{
    const permit=checked(VoiceCastingPermitSchema,input),binding=this.binding(bindingInput);signal.throwIfAborted();
    await projectCommandTransaction(this.pool,'voice provider active slot',async client=>{await this.task(client,permit.taskId,true);const original=await this.original(client,binding,permit.taskId,permit.candidateId);await this.namespace(client,binding,false);signal.throwIfAborted();const row=await this.selected(client,permit.taskId,permit.candidateId);if(!row)fail('NOT_FOUND','active slot');const actual=this.decode(row);if(actual.released||row.preparation_id!==original.reference.preparationId||row.candidate_index!==original.index||!same(actual.binding,binding)||!same(actual.permit,permit))fail('CONFLICT','slot is not active');});
  }
  private async evidence(client:PoolClient,row:PermitRow,binding:VoiceCastingConnectionBinding,input:VoiceCastingReleaseEvidence){
    const original=await this.original(client,binding,row.task_id,row.candidate_id);if(row.preparation_id!==original.reference.preparationId||row.candidate_index!==original.index)fail('STORAGE_FAILED','release original candidate');
    const evidence=input.state==='not_submitted'?parsed(VoiceCastingSubmissionSchema,input):checked(VoiceCastingTerminalSchema,input);
    if(evidence.candidateId!==row.candidate_id||evidence.bindingDigest!==binding.digest||evidence.state==='submitted')fail('CONFLICT','release must prove no submission or a terminal');
    const key={tenantId:this.tenantId,taskId:row.task_id},stepKey=`voice.candidate.${original.index}.${evidence.state==='not_submitted'?'submit':'monitor'}`;
    const result=await client.query<{kind:string;status:string;output:unknown;idempotency_key:string}>('SELECT kind,status,output,idempotency_key FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key=$3',[this.tenantId,row.task_id,stepKey]),step=result.rows[0];
    if(result.rows.length!==1||!step||step.kind!=='external'||step.status!=='completed'||step.idempotency_key!==stepIdempotencyKey(key,stepKey)||!same(step.output,evidence))fail('CONFLICT','release evidence is not completed journal output');
    if(evidence.state==='not_submitted'){if(evidence.requestDigest!==original.candidate.requestDigest)fail('CONFLICT','not-submitted request digest');}
    else{
      const submitKey=`voice.candidate.${original.index}.submit`,submits=await client.query<{kind:string;status:string;output:unknown;idempotency_key:string}>('SELECT kind,status,output,idempotency_key FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key=$3',[this.tenantId,row.task_id,submitKey]),submitted=submits.rows[0];
      if(submits.rows.length!==1||!submitted||submitted.kind!=='external'||submitted.status!=='completed')fail('CONFLICT','original submitted prompt');const submission=parsed(VoiceCastingSubmissionSchema,submitted.output);
      if(submission.state!=='submitted'||submission.candidateId!==row.candidate_id||submission.bindingDigest!==binding.digest||submission.requestDigest!==original.candidate.requestDigest||submission.callKey!==original.candidate.callKey||submission.promptId!==evidence.promptId||evidence.requestDigest!==original.candidate.requestDigest||evidence.outputNodeId!==original.outputNodeId||submission.stepKey!==stepIdempotencyKey(key,submitKey)||submitted.idempotency_key!==submission.stepKey)fail('CONFLICT','terminal belongs to another prompt');
    }
    return evidence;
  }
  async release(input:VoiceCastingPermit,evidenceInput:VoiceCastingReleaseEvidence,signal:AbortSignal){
    const permit=checked(VoiceCastingPermitSchema,input);signal.throwIfAborted();
    return projectCommandTransaction(this.pool,'voice provider slot release',async client=>{
      await this.task(client,permit.taskId,false);const row=await this.selected(client,permit.taskId,permit.candidateId);if(!row)fail('NOT_FOUND','release slot');const actual=this.decode(row);if(!same(actual.permit,permit))fail('CONFLICT','release original receipt');await this.namespace(client,actual.binding,false);signal.throwIfAborted();
      const evidence=await this.evidence(client,row,actual.binding,evidenceInput),evidenceDigest=hash(evidence),reason=evidence.state==='not_submitted'?'not_submitted' as const:'terminal' as const;
      if(actual.released){if(actual.released.reason!==reason||actual.released.evidenceDigest!==evidenceDigest)fail('CONFLICT','original release differs');return actual.released;}
      const body={id:permit.id,taskId:permit.taskId,candidateId:permit.candidateId,bindingDigest:permit.bindingDigest,state:'released' as const,evidenceDigest,reason},released=checked(VoiceCastingPermitReleaseSchema,{...body,digest:hash(body)});
      await this.saveRelease(client,row,released,evidence);return released;
    });
  }
  private async saveRelease(client:PoolClient,row:PermitRow,released:Released,evidence:unknown):Promise<void>{
    const result=await client.query("UPDATE camery_voice_casting.provider_permits SET state='released',release_record=$4::jsonb,release_digest=$5,evidence=$6::jsonb,evidence_digest=$7 WHERE tenant_id=$1 AND task_id=$2 AND candidate_id=$3 AND state='held'",[this.tenantId,row.task_id,row.candidate_id,projectCommandJson(released,16_384),released.digest,projectCommandJson(evidence,16_384),released.evidenceDigest]);
    if(result.rowCount!==1)fail('CONFLICT','release state changed');const actual=await this.selected(client,row.task_id,row.candidate_id);if(!actual||!same(this.decode(actual).released,released))fail('STORAGE_FAILED','actual release acknowledgement');
  }
  /** Explicit host cleanup only: a closed/fenced task with no submit checkpoint anywhere cannot have invoked /prompt. */
  async releaseNeverSubmitted(input:z.infer<typeof Cleanup>,signal:AbortSignal){
    const request=parsed(Cleanup,input);signal.throwIfAborted();
    return projectCommandTransaction(this.pool,'voice unused provider slot cleanup',async client=>{
      const task=await this.task(client,request.taskId,false),row=await this.selected(client,request.taskId,request.candidateId);if(!row)fail('NOT_FOUND','unused slot');const actual=this.decode(row);await this.namespace(client,actual.binding,false);
      const evidence={contractVersion:1,tenantId:this.tenantId,taskId:request.taskId,candidateId:request.candidateId,expectedFence:request.expectedFence,actorId:request.actorId,proof:'closed_task_without_any_submit_checkpoint'},evidenceDigest=hash(evidence);
      if(actual.released){if(actual.released.reason!=='no_submit_step'||actual.released.evidenceDigest!==evidenceDigest)fail('CONFLICT','unused cleanup differs');return actual.released;}
      if(!['failed','cancelled'].includes(task.status)||task.owner!==null||task.lease_until!==null||task.fence!==request.expectedFence)fail('CONFLICT','unused cleanup needs closed original fence');
      const original=await this.original(client,actual.binding,request.taskId,request.candidateId);if(row.preparation_id!==original.reference.preparationId||row.candidate_index!==original.index)fail('STORAGE_FAILED','unused original candidate');
      const submits=await client.query("SELECT 1 FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND (step_key ~ '^voice[.]candidate[.][0-7][.]submit$' OR kind='external') LIMIT 1",[this.tenantId,request.taskId]);signal.throwIfAborted();if(submits.rows.length)fail('CONFLICT','a submit or external checkpoint exists');
      const body={id:actual.permit.id,taskId:request.taskId,candidateId:request.candidateId,bindingDigest:actual.binding.digest,state:'released' as const,reason:'no_submit_step' as const,actorId:request.actorId,expectedFence:request.expectedFence,evidenceDigest},released=checked(VoiceCastingUnusedPermitCleanupSchema,{...body,digest:hash(body)});
      await this.saveRelease(client,row,released,evidence);return released;
    });
  }
}
