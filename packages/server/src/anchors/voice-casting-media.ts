import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {stepIdempotencyKey} from '@camery/durable';
import {VoiceCastingPreparationSchema} from '@camery/ir/voice-casting';
import {VoiceCastingTaskReferenceSchema,VOICE_CASTING_WORKFLOW,VOICE_CASTING_WORKFLOW_VERSION,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {readVoiceCastingPreparationInTransaction} from './voice-casting-store.js';
import {readVoiceCastingLaunchInTransaction} from './voice-casting-launch-store.js';
import {voiceCastingTaskId,originalVoiceCastingLaunch} from './voice-casting-launch-record.js';
import {VoiceCastingTerminalSchema} from './voice-casting-output.js';
import {probeVoiceCastingWav,voiceCastingAudioSpecification,VoiceCastingAudioProbeSchema} from './voice-casting-audio.js';
import {VoiceCastingArchiveSchema,VoiceCastingConnectionBindingSchema,VoiceCastingSubmissionSchema,type VoiceCastingArchive,type VoiceCastingExecutionPorts} from './voice-casting-execution.js';

const MEDIA_BYTES=67_108_864,Name=VoiceCastingPreparationSchema.shape.tenantId,Stable=VoiceCastingPreparationSchema.shape.preparationId,Hash=VoiceCastingPreparationSchema.shape.digest;
const Read=z.strictObject({reference:VoiceCastingTaskReferenceSchema,taskId:Name,candidateId:Stable});
const Archive=Read.extend({requestDigest:Hash,binding:VoiceCastingConnectionBindingSchema,terminal:VoiceCastingTerminalSchema,audio:VoiceCastingAudioProbeSchema,specification:VoiceCastingArchiveSchema.shape.specification,reasons:VoiceCastingArchiveSchema.shape.reasons});
type ArchiveInput=Parameters<VoiceCastingExecutionPorts['media']['archive']>[0];
type Row={tenant_id:string;project_key:string;preparation_id:string;task_id:string;candidate_id:string;object_key:string;request_digest:string;binding_digest:string;terminal_digest:string;media_sha256:string;media_bytes:number;media:Buffer;receipt:unknown;receipt_digest:string;archived_at:Date|string};
type Step={step_key:string;kind:string;status:string;input:unknown;output:unknown;idempotency_key:string};
const hash=(input:unknown)=>projectCommandDigest(input,1_048_576,'voice archived media identity');
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function fail(code:'INVALID_INPUT'|'CONFLICT'|'NOT_FOUND'|'STORAGE_FAILED',detail:string):never{throw new ProjectApplicationError(code,'voice archived media '+detail);}
function checked<S extends z.ZodType<{digest:string}>>(schema:S,input:unknown):z.infer<S>{const value=captureProjectCommand(schema,input,'voice media receipt',32_768),{digest,...body}=value;if(hash(body)!==digest)fail('STORAGE_FAILED','receipt digest');return value;}
function key(reference:VoiceCastingTaskReference){return {tenantId:reference.tenantId,projectKey:reference.projectKey,preparationId:reference.preparationId,subjectId:reference.subjectId,authorId:reference.authorId,target:{tenantId:reference.nativeTenantId,projectId:reference.nativeProjectId}};}
const objectKey=(input:z.infer<typeof Read>)=>'voice-media-'+hash(input);

/** Read-only archive adapter. Uses the pure bounded WAV decoder; no process, filesystem, model connection or write capability is needed. */
export class PostgresVoiceCastingMediaReader{
  protected readonly tenantId:string;
  constructor(protected readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(Name,tenantId,'voice media business tenant',1024);}
  protected readKey(input:unknown){const value=captureProjectCommand(Read,input,'voice stored media key',16_384);if(value.reference.tenantId!==this.tenantId||value.taskId!==voiceCastingTaskId(value.reference))fail('CONFLICT','original task scope');return value;}
  protected async selected(client:Pick<PoolClient,'query'>,input:z.infer<typeof Read>):Promise<Row|null>{
    const result=await client.query<Row>('SELECT * FROM camery_voice_casting.media_archives WHERE tenant_id=$1 AND task_id=$2 AND candidate_id=$3',[this.tenantId,input.taskId,input.candidateId]);
    if(result.rows.length>1)fail('STORAGE_FAILED','duplicate candidate archive');return result.rows[0]??null;
  }
  protected decode(row:Row,input:z.infer<typeof Read>){
    const receipt=checked(VoiceCastingArchiveSchema,row.receipt),bytes=row.media;
    if(!(bytes instanceof Uint8Array)||bytes.byteLength<44||bytes.byteLength>MEDIA_BYTES)fail('STORAGE_FAILED','actual bounded blob');
    const archivedAt=row.archived_at instanceof Date?row.archived_at.toISOString():row.archived_at;
    if(row.tenant_id!==this.tenantId||row.project_key!==input.reference.projectKey||row.preparation_id!==input.reference.preparationId||row.task_id!==input.taskId||row.candidate_id!==input.candidateId||!same(receipt.reference,input.reference)||receipt.taskId!==input.taskId||receipt.candidateId!==input.candidateId||row.object_key!==objectKey(input)||receipt.media.objectKey!==row.object_key||receipt.requestDigest!==row.request_digest||receipt.bindingDigest!==row.binding_digest||receipt.digest!==row.receipt_digest||receipt.archivedAt!==archivedAt||receipt.media.sha256!==row.media_sha256||receipt.media.bytes!==row.media_bytes||bytes.byteLength!==row.media_bytes||sha(bytes)!==row.media_sha256)fail('STORAGE_FAILED','stored blob and receipt identity');
    const audio=probeVoiceCastingWav(new Uint8Array(bytes));if(!same(audio,receipt.media.audio))fail('STORAGE_FAILED','actual PCM WAV metadata');return {receipt,bytes:new Uint8Array(bytes)};
  }
  async read(input:Parameters<VoiceCastingExecutionPorts['media']['read']>[0],signal:AbortSignal){
    const request=this.readKey(input);signal.throwIfAborted();
    try{const row=await this.selected(this.pool,request);signal.throwIfAborted();if(!row)fail('NOT_FOUND','original candidate blob');return this.decode(row,request);}
    catch(error){if(error instanceof ProjectApplicationError||signal.aborted)throw error;fail('STORAGE_FAILED','read');}
  }
}

/** Original candidate bytes + immutable receipt in one SQL row. No filesystem URL, new native Asset, adoption or budget settlement. */
export class PostgresVoiceCastingMedia extends PostgresVoiceCastingMediaReader{
  private originalArchive(row:Row,readKey:z.infer<typeof Read>,request:z.infer<typeof Archive>,byteLength:number){
    const actual=this.decode(row,readKey),r=actual.receipt;
    if(row.terminal_digest!==request.terminal.digest||r.requestDigest!==request.requestDigest||r.bindingDigest!==request.binding.digest||r.promptId!==request.terminal.promptId||!same(r.remoteFile,request.terminal.file)||r.media.sha256!==request.audio.sha256||r.media.bytes!==byteLength||r.outputNodeId!==request.terminal.outputNodeId||!same(r.media.audio,request.audio)||r.specification!==request.specification||!same(r.reasons,request.reasons))fail('CONFLICT','original archive differs');return r;
  }
  async archive(input:ArchiveInput,signal:AbortSignal):Promise<VoiceCastingArchive>{
    signal.throwIfAborted();if(!(input.bytes instanceof Uint8Array)||input.bytes.byteLength<44||input.bytes.byteLength>MEDIA_BYTES)fail('INVALID_INPUT','bounded archive bytes');
    const bytes=Buffer.from(input.bytes),{bytes:_bytes,...metadata}=input,request=captureProjectCommand(Archive,metadata,'voice original archive metadata',32_768),readKey=this.readKey({reference:request.reference,taskId:request.taskId,candidateId:request.candidateId});
    const binding=checked(VoiceCastingConnectionBindingSchema,request.binding),terminal=checked(VoiceCastingTerminalSchema,request.terminal);
    if(binding.tenantId!==this.tenantId||binding.projectKey!==request.reference.projectKey||terminal.state!=='remote_succeeded'||terminal.file===null||terminal.candidateId!==request.candidateId||terminal.requestDigest!==request.requestDigest||terminal.bindingDigest!==binding.digest||sha(bytes)!==request.audio.sha256||request.audio.bytes!==bytes.length)fail('CONFLICT','terminal and downloaded bytes');
    // A committed original is authoritative when its ACK was lost; no current model/connection configuration is required.
    try{const prior=await this.selected(this.pool,readKey);signal.throwIfAborted();if(prior)return this.originalArchive(prior,readKey,request,bytes.length);}
    catch(error){if(error instanceof ProjectApplicationError||signal.aborted)throw error;fail('STORAGE_FAILED','original archive recovery');}
    const audio=probeVoiceCastingWav(bytes);if(!same(audio,request.audio))fail('CONFLICT','actual decoded PCM metadata');
    return projectCommandTransaction(this.pool,'voice original media archive',async client=>{
      const tasks=await client.query<{workflow:string;version:number;input:unknown;max_attempts:number;status:string;owner:string|null;live:boolean}>('SELECT workflow,version,input,max_attempts,status,owner,COALESCE(lease_until>clock_timestamp(),false) AS live FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2 FOR UPDATE',[this.tenantId,request.taskId]),task=tasks.rows[0];signal.throwIfAborted();
      if(tasks.rows.length!==1||!task||task.workflow!==VOICE_CASTING_WORKFLOW||task.version!==VOICE_CASTING_WORKFLOW_VERSION||task.max_attempts!==1||!same(task.input,request.reference))fail('CONFLICT','actual original task');
      const prior=await this.selected(client,readKey);
      if(prior)return this.originalArchive(prior,readKey,request,bytes.length);
      if(task.status!=='running'||task.owner===null||task.live!==true)fail('CONFLICT','new archive needs live task');
      const originalKey=key(request.reference),record=await readVoiceCastingPreparationInTransaction(client,originalKey),launch=await readVoiceCastingLaunchInTransaction(client,originalKey);signal.throwIfAborted();
      if(!record||!launch)fail('NOT_FOUND','original preparation and launch');originalVoiceCastingLaunch(launch.receipt,record);
      const p=record.preparation,index=record.execution.candidates.findIndex(value=>value.id===request.candidateId),candidate=record.execution.candidates[index];
      if(!candidate||!same(launch.receipt.reference,request.reference)||record.recordDigest!==request.reference.recordDigest||p.digest!==request.reference.preparationDigest||candidate.requestDigest!==request.requestDigest||record.execution.profileDigest!==binding.profileDigest||p.profile.connectionId!==binding.connectionId||!same(p.profile.mode,binding.mode)||terminal.outputNodeId!==p.profile.outputNodeId)fail('CONFLICT','fixed candidate and preparation');
      const measured=voiceCastingAudioSpecification(audio,p.audio),specification=measured.specification;if(request.specification!==specification||!same(request.reasons,measured.reasons))fail('CONFLICT','original measured audio specification');
      const submitKey=`voice.candidate.${index}.submit`,monitorKey=`voice.candidate.${index}.monitor`,archiveKey=`voice.candidate.${index}.archive`,steps=await client.query<Step>('SELECT step_key,kind,status,input,output,idempotency_key FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key=ANY($3::text[])',[this.tenantId,request.taskId,['voice.connection',submitKey,monitorKey,archiveKey]]);
      const connection=steps.rows.find(value=>value.step_key==='voice.connection'),submit=steps.rows.find(value=>value.step_key===submitKey),monitor=steps.rows.find(value=>value.step_key===monitorKey),archive=steps.rows.find(value=>value.step_key===archiveKey),taskKey={tenantId:this.tenantId,taskId:request.taskId};
      if(steps.rows.length!==4||!connection||connection.kind!=='replayable'||connection.status!=='completed'||!same(connection.output,binding)||!submit||submit.kind!=='external'||submit.status!=='completed'||submit.idempotency_key!==stepIdempotencyKey(taskKey,submitKey)||!monitor||monitor.kind!=='external'||monitor.status!=='completed'||monitor.idempotency_key!==stepIdempotencyKey(taskKey,monitorKey)||!same(monitor.output,terminal)||!archive||archive.kind!=='external'||archive.status!=='running'||archive.idempotency_key!==stepIdempotencyKey(taskKey,archiveKey)||!same(archive.input,{reference:request.reference,candidateId:request.candidateId,requestDigest:request.requestDigest,bindingDigest:binding.digest,terminalDigest:terminal.digest}))fail('CONFLICT','actual completed prompt and open archive journal');
      const submission=captureProjectCommand(VoiceCastingSubmissionSchema,submit.output,'voice archived original submit',4096);
      if(submission.state!=='submitted'||submission.candidateId!==candidate.id||submission.requestDigest!==candidate.requestDigest||submission.callKey!==candidate.callKey||submission.promptId!==terminal.promptId||submission.bindingDigest!==binding.digest||submission.stepKey!==submit.idempotency_key||!same(monitor.input,{submission,bindingDigest:binding.digest}))fail('CONFLICT','original submitted prompt');
      const archivedAt=new Date().toISOString(),body={contractVersion:1 as const,reference:request.reference,taskId:request.taskId,candidateId:request.candidateId,requestDigest:request.requestDigest,bindingDigest:binding.digest,promptId:terminal.promptId,outputNodeId:terminal.outputNodeId,remoteFile:terminal.file,media:{objectKey:objectKey(readKey),sha256:audio.sha256,bytes:bytes.length,audio},specification,reasons:[...measured.reasons],archivedAt},receipt=checked(VoiceCastingArchiveSchema,{...body,digest:hash(body)});
      signal.throwIfAborted();await client.query('INSERT INTO camery_voice_casting.media_archives(tenant_id,project_key,preparation_id,task_id,candidate_id,object_key,request_digest,binding_digest,terminal_digest,media_sha256,media_bytes,media,receipt,receipt_digest,archived_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15::timestamptz)',[this.tenantId,request.reference.projectKey,request.reference.preparationId,request.taskId,request.candidateId,receipt.media.objectKey,request.requestDigest,binding.digest,terminal.digest,audio.sha256,bytes.length,bytes,projectCommandJson(receipt,16_384),receipt.digest,archivedAt]);
      const saved=await this.selected(client,readKey);if(!saved)fail('STORAGE_FAILED','archive acknowledgement');const actual=this.decode(saved,readKey);if(!same(actual.receipt,receipt))fail('STORAGE_FAILED','actual archive receipt');return actual.receipt;
    });
  }
}
