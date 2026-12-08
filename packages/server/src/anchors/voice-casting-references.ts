import type {Pool,QueryResultRow} from 'pg';
import {z} from 'zod';
import {Asset} from '@camery/ir';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {VoiceCastingPreparationSchema} from '@camery/ir/voice-casting';
import {VoiceCastingTaskReferenceSchema,VOICE_CASTING_WORKFLOW,VOICE_CASTING_WORKFLOW_VERSION,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {ComfyImageInputs,type CallContext} from '@camery/model-modes';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {readVoiceCastingPreparationInTransaction} from './voice-casting-store.js';
import {readVoiceCastingLaunchInTransaction} from './voice-casting-launch-store.js';
import {captureVoiceCastingLaunch,voiceCastingTaskId,originalVoiceCastingLaunch} from './voice-casting-launch-record.js';
import type {VoiceCastingRecord} from './voice-casting-record.js';
import {VoiceCastingConnectionBindingSchema,VoiceCastingReferenceTransferSchema,type VoiceCastingConnectionBinding,type VoiceCastingReferenceTransfer,type VoiceCastingExecutionPorts} from './voice-casting-execution.js';
import {probeVoiceCastingWav} from './voice-casting-audio.js';
import {VoiceCastingWavMimeSchema} from './voice-casting-contracts.js';
import type {LocalVoiceCastingInputFiles} from './voice-casting-input-files.js';
import type {LocalVoiceCastingReferenceFiles} from './voice-casting-reference-files.js';

const p=VoiceCastingPreparationSchema.shape,Reference=p.references.element,Name=p.tenantId,Stable=p.preparationId;
const Stage=z.strictObject({reference:VoiceCastingTaskReferenceSchema,taskId:Name,binding:VoiceCastingConnectionBindingSchema,asset:Reference});
const Historical=z.strictObject({collection:z.literal('assets'),object_id:Stable,version:z.int().positive().max(Number.MAX_SAFE_INTEGER),snapshot_revision:z.int().positive().max(Number.MAX_SAFE_INTEGER),value:Asset,parent_version:z.int().positive().nullable(),change_set_id:Stable.nullable()});
const hash=(input:unknown,bytes=1_048_576)=>projectCommandDigest(input,bytes,'voice reference evidence');
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
function fail(code:'CONFLICT'|'STORAGE_FAILED'|'NOT_FOUND'|'INVALID_INPUT',detail:string):never{throw new ProjectApplicationError(code,'voice reference '+detail);}
function checked<S extends z.ZodType<{digest:string}>>(schema:S,input:unknown):z.infer<S>{const value=captureProjectCommand(schema,input,'voice reference receipt',32_768),{digest,...body}=value;if(hash(body)!==digest)fail('STORAGE_FAILED','receipt digest');return value;}
const sourceKey=(reference:VoiceCastingTaskReference)=>({tenantId:reference.tenantId,projectKey:reference.projectKey,preparationId:reference.preparationId,subjectId:reference.subjectId,authorId:reference.authorId,target:{tenantId:reference.nativeTenantId,projectId:reference.nativeProjectId}});

/** Actual pinned audio staging into an installed shared/local input root, followed by original Comfy /view byte readback. */
export class PostgresVoiceCastingReferences{
  private readonly tenantId:string;
  private readonly resolve:VoiceCastingExecutionPorts['connections']['resolve'];
  private readonly stageFile:LocalVoiceCastingInputFiles['stage'];
  private readonly readFile:LocalVoiceCastingReferenceFiles['read'];
  constructor(private readonly pool:Pool,input:{tenantId:string;connections:VoiceCastingExecutionPorts['connections'];files:LocalVoiceCastingReferenceFiles;inputs:LocalVoiceCastingInputFiles}){
    this.tenantId=captureProjectCommand(Name,input.tenantId,'voice reference business tenant',1024);
    this.resolve=input.connections.resolve.bind(input.connections);this.stageFile=input.inputs.stage.bind(input.inputs);this.readFile=input.files.read.bind(input.files);
  }
  private binding(input:VoiceCastingConnectionBinding){const binding=checked(VoiceCastingConnectionBindingSchema,input);if(binding.tenantId!==this.tenantId)fail('CONFLICT','business tenant');return binding;}
  private async rows<Row extends QueryResultRow>(text:string,values:unknown[],operation:string,signal:AbortSignal):Promise<Row[]>{
    try{const result=await this.pool.query<Row>(text,values);signal.throwIfAborted();return result.rows;}
    catch(error){if(signal.aborted)signal.throwIfAborted();if(error instanceof ProjectApplicationError)throw error;fail('STORAGE_FAILED',operation);}
  }
  private async frame(reference:VoiceCastingTaskReference,taskId:string,binding:VoiceCastingConnectionBinding,signal:AbortSignal){
    if(reference.tenantId!==this.tenantId||reference.projectKey!==binding.projectKey||voiceCastingTaskId(reference)!==taskId)fail('CONFLICT','original reference scope');
    return projectCommandTransaction(this.pool,'voice reference original source',async client=>{
      const key=sourceKey(reference),record=await readVoiceCastingPreparationInTransaction(client,key),launch=await readVoiceCastingLaunchInTransaction(client,key);signal.throwIfAborted();
      if(!record||!launch)fail('NOT_FOUND','original preparation and launch');originalVoiceCastingLaunch(launch.receipt,record);
      if(!same(launch.receipt.reference,reference)||record.recordDigest!==reference.recordDigest||record.preparation.digest!==reference.preparationDigest||record.execution.profileDigest!==binding.profileDigest||record.preparation.profile.connectionId!==binding.connectionId||!same(record.preparation.profile.mode,binding.mode))fail('CONFLICT','original preparation and connection');
      const tasks=await client.query<{workflow:string;version:number;input:unknown;max_attempts:number;status:string;owner:string|null;live:boolean}>('SELECT workflow,version,input,max_attempts,status,owner,COALESCE(lease_until>clock_timestamp(),false) AS live FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2',[this.tenantId,taskId]),task=tasks.rows[0];
      if(tasks.rows.length!==1||!task||task.workflow!==VOICE_CASTING_WORKFLOW||task.version!==VOICE_CASTING_WORKFLOW_VERSION||task.max_attempts!==1||task.status!=='running'||task.owner===null||task.live!==true||!same(task.input,reference))fail('CONFLICT','live original task');
      const connections=await client.query<{kind:string;status:string;output:unknown}>("SELECT kind,status,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key='voice.connection'",[this.tenantId,taskId]),connection=connections.rows[0];signal.throwIfAborted();
      if(connections.rows.length!==1||!connection||connection.kind!=='replayable'||connection.status!=='completed'||!same(connection.output,binding))fail('CONFLICT','journalled original physical connection');return record;
    });
  }
  private async inputs(reference:VoiceCastingTaskReference,record:VoiceCastingRecord,binding:VoiceCastingConnectionBinding,signal:AbortSignal){
    const resolved=await this.resolve(reference,record,signal),actual=this.binding(captureProjectCommand(VoiceCastingConnectionBindingSchema,resolved.binding,'voice reference resolved connection',16_384));
    if(!same(actual,binding))fail('CONFLICT','physical connection changed');return new ComfyImageInputs(resolved.transport);
  }
  private async nativeAsset(reference:VoiceCastingTaskReference,record:VoiceCastingRecord,plan:z.infer<typeof Reference>,signal:AbortSignal){
    return projectCommandTransaction(this.pool,'voice exact original asset declaration',async client=>{
      const source={...record.preparation.source,snapshotRevision:record.preparation.context.source.snapshotRevision},snapshots=await client.query<{package:unknown}>('SELECT package FROM camery_versioning.snapshots WHERE tenant_id=$1 AND project_id=$2 AND revision=$3',[reference.nativeTenantId,reference.nativeProjectId,source.snapshotRevision]);signal.throwIfAborted();
      if(snapshots.rows.length!==1||hash(snapshots.rows[0]!.package,67_108_864)!==source.packageDigest)fail('STORAGE_FAILED','original adopted snapshot digest');
      const snapshot=captureProjectCommand(StoryboardPackageV09,snapshots.rows[0]!.package,'voice original native snapshot',67_108_864);
      if(snapshot.project.id!==reference.nativeProjectId||snapshot.package_id!==source.packageId||snapshot.revision.number!==source.snapshotRevision||snapshot.revision.status!=='adopted')fail('STORAGE_FAILED','native snapshot identity');
      let asset=snapshot.assets.find(value=>value.id===plan.asset.assetId&&value.version===plan.asset.assetVersion);
      if(!asset){
        const history=await client.query<{snapshot_revision:string;record:unknown}>('SELECT snapshot_revision::text,record FROM camery_versioning.object_revisions WHERE tenant_id=$1 AND project_id=$2 AND object_id=$3 AND version=$4',[reference.nativeTenantId,reference.nativeProjectId,plan.asset.assetId,plan.asset.assetVersion]);signal.throwIfAborted();
        if(history.rows.length!==1)fail('NOT_FOUND','exact retained asset history');const row=history.rows[0]!,old=captureProjectCommand(Historical,row.record,'voice retained native asset',65_536);
        if(old.object_id!==plan.asset.assetId||old.version!==plan.asset.assetVersion||String(old.snapshot_revision)!==row.snapshot_revision||old.snapshot_revision>source.snapshotRevision)fail('STORAGE_FAILED','retained asset history identity');asset=old.value;
      }
      if(asset.id!==plan.asset.assetId||asset.version!==plan.asset.assetVersion||asset.status!=='ready'||asset.media_type!=='audio'||plan.asset.mediaType!=='audio'||asset.file.sha256!==plan.asset.sha256||!VoiceCastingWavMimeSchema.safeParse(asset.file.mime_type).success)fail('CONFLICT','pinned ready WAV bytes declaration');return asset;
    });
  }
  private call(taskId:string,plan:z.infer<typeof Reference>,binding:VoiceCastingConnectionBinding,signal:AbortSignal):CallContext{return {tenantId:this.tenantId,connectionId:binding.connectionId,modeDigest:binding.mode.digest,idempotencyKey:`${taskId}-reference-${plan.rank}`,signal};}
  private audio(bytes:Uint8Array,plan:z.infer<typeof Reference>,signal:AbortSignal){
    signal.throwIfAborted();const audio=probeVoiceCastingWav(bytes);if(audio.sha256!==plan.asset.sha256||audio.peakMagnitude===0)fail('CONFLICT','actual non-silent reference WAV and original SHA');signal.throwIfAborted();return audio;
  }
  async stage(input:Parameters<VoiceCastingExecutionPorts['references']['stage']>[0],signal:AbortSignal):Promise<VoiceCastingReferenceTransfer>{
    const request=captureProjectCommand(Stage,input,'voice original reference transfer',32_768),binding=this.binding(request.binding);signal.throwIfAborted();
    const record=await this.frame(request.reference,request.taskId,binding,signal),plan=record.preparation.references[request.asset.rank];if(!plan||!same(plan,request.asset))fail('CONFLICT','frozen input slot');
    const declaration=await this.nativeAsset(request.reference,record,plan,signal),inputs=await this.inputs(request.reference,record,binding,signal),call=this.call(request.taskId,plan,binding,signal);
    let remote=await inputs.read(plan.plannedInputName,call);
    if(remote===null){
      const bytes=await this.readFile(request.reference,declaration,signal);this.audio(bytes,plan,signal);
      await this.stageFile(request.reference,binding,plan.plannedInputName,bytes,signal);
      remote=await inputs.read(plan.plannedInputName,call);if(remote===null)fail('NOT_FOUND','uploaded input unavailable');
    }
    const audio=this.audio(remote.bytes,plan,signal),body={taskId:request.taskId,asset:plan.asset,role:plan.role,rank:plan.rank,slot:plan.slot,bindingDigest:binding.digest,plannedInputName:plan.plannedInputName,sha256:plan.asset.sha256,bytes:remote.bytes.byteLength,audio};signal.throwIfAborted();
    return checked(VoiceCastingReferenceTransferSchema,{...body,digest:hash(body)});
  }
  async assertAvailable(input:VoiceCastingReferenceTransfer,bindingInput:VoiceCastingConnectionBinding,signal:AbortSignal):Promise<void>{
    const transfer=checked(VoiceCastingReferenceTransferSchema,input),binding=this.binding(bindingInput);signal.throwIfAborted();if(transfer.bindingDigest!==binding.digest)fail('CONFLICT','original transfer connection');
    const launches=await this.rows<{record:unknown}>('SELECT record FROM camery_voice_casting.launches WHERE tenant_id=$1 AND project_key=$2 AND task_id=$3',[this.tenantId,binding.projectKey,transfer.taskId],'original transfer launch read',signal);
    if(launches.length!==1)fail('NOT_FOUND','original transfer launch');const launch=captureVoiceCastingLaunch(launches[0]!.record),reference=launch.receipt.reference,record=await this.frame(reference,transfer.taskId,binding,signal),plan=record.preparation.references.find(value=>value.slot===transfer.slot);
    if(!plan||!same(plan.asset,transfer.asset)||plan.role!==transfer.role||plan.rank!==transfer.rank||plan.plannedInputName!==transfer.plannedInputName||transfer.sha256!==plan.asset.sha256)fail('CONFLICT','original staged asset');
    const steps=await this.rows<{kind:string;status:string;output:unknown}>('SELECT kind,status,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key=$3',[this.tenantId,transfer.taskId,`voice.reference.${plan.rank}`],'completed transfer journal read',signal),step=steps[0];
    if(steps.length!==1||!step||step.kind!=='replayable'||step.status!=='completed'||!same(step.output,transfer))fail('CONFLICT','actual completed transfer journal');
    const inputs=await this.inputs(reference,record,binding,signal),remote=await inputs.read(plan.plannedInputName,this.call(transfer.taskId,plan,binding,signal));if(remote===null)fail('NOT_FOUND','staged input no longer available');
    const audio=this.audio(remote.bytes,plan,signal);if(remote.bytes.byteLength!==transfer.bytes||!same(audio,transfer.audio))fail('CONFLICT','staged input bytes or metadata changed');signal.throwIfAborted();
  }
}
