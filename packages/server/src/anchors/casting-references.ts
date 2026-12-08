import {createHash} from 'node:crypto';
import type {Pool,QueryResultRow} from 'pg';
import {z} from 'zod';
import {Asset} from '@camery/ir';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {AnchorCastingPreparationSchema} from '@camery/ir/anchor-casting';
import {AnchorCastingTaskReferenceSchema,ANCHOR_CASTING_WORKFLOW,ANCHOR_CASTING_WORKFLOW_VERSION,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {ComfyImageInputs,type CallContext} from '@camery/model-modes';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {readCastingPreparationInTransaction} from './casting-store.js';
import {readCastingLaunchInTransaction} from './casting-launch-store.js';
import {captureCastingLaunch,castingTaskId,originalCastingLaunch} from './casting-launch-record.js';
import type {CastingRecord} from './casting-record.js';
import {CastingConnectionBindingSchema,CastingReferenceTransferSchema,CastingImageProbeSchema,type CastingConnectionBinding,type CastingReferenceTransfer,type CastingExecutionPorts} from './casting-execution.js';
import type {LocalCastingReferenceFiles} from './casting-reference-files.js';

const p=AnchorCastingPreparationSchema.shape,Reference=p.references.element,Name=p.tenantId,Stable=p.preparationId;
const Stage=z.strictObject({reference:AnchorCastingTaskReferenceSchema,taskId:Name,binding:CastingConnectionBindingSchema,asset:Reference});
const Historical=z.strictObject({collection:z.literal('assets'),object_id:Stable,version:z.int().positive().max(Number.MAX_SAFE_INTEGER),snapshot_revision:z.int().positive().max(Number.MAX_SAFE_INTEGER),value:Asset,parent_version:z.int().positive().nullable(),change_set_id:Stable.nullable()});
const hash=(input:unknown,bytes=1_048_576)=>projectCommandDigest(input,bytes,'casting reference evidence');
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function fail(code:'CONFLICT'|'STORAGE_FAILED'|'NOT_FOUND'|'INVALID_INPUT',detail:string):never{throw new ProjectApplicationError(code,'casting reference '+detail);}
function checked<S extends z.ZodType<{digest:string}>>(schema:S,input:unknown):z.infer<S>{const value=captureProjectCommand(schema,input,'casting reference receipt',32_768),{digest,...body}=value;if(hash(body)!==digest)fail('STORAGE_FAILED','receipt digest');return value;}
const sourceKey=(reference:AnchorCastingTaskReference)=>({tenantId:reference.tenantId,projectKey:reference.projectKey,preparationId:reference.preparationId,subjectId:reference.subjectId,authorId:reference.authorId,target:{tenantId:reference.nativeTenantId,projectId:reference.nativeProjectId}});
const mime=(reference:z.infer<typeof Reference>)=>reference.plannedInputName.endsWith('.png')?'image/png' as const:reference.plannedInputName.endsWith('.jpg')?'image/jpeg' as const:'image/webp' as const;

/** Content-addressed input staging against the actual original native source and physical ComfyUI binding. */
export class PostgresCastingReferences{
  private readonly tenantId:string;
  private readonly resolve:CastingExecutionPorts['connections']['resolve'];
  private readonly probe:CastingExecutionPorts['media']['probe'];
  private readonly readFile:LocalCastingReferenceFiles['read'];
  constructor(private readonly pool:Pool,input:{tenantId:string;connections:CastingExecutionPorts['connections'];media:Pick<CastingExecutionPorts['media'],'probe'>;files:LocalCastingReferenceFiles}){
    this.tenantId=captureProjectCommand(Name,input.tenantId,'casting reference business tenant',1024);
    this.resolve=input.connections.resolve.bind(input.connections);this.probe=input.media.probe.bind(input.media);this.readFile=input.files.read.bind(input.files);
  }
  private binding(input:CastingConnectionBinding){const binding=checked(CastingConnectionBindingSchema,input);if(binding.tenantId!==this.tenantId)fail('CONFLICT','business tenant');return binding;}
  private async rows<Row extends QueryResultRow>(text:string,values:unknown[],operation:string,signal:AbortSignal):Promise<Row[]>{
    try{const result=await this.pool.query<Row>(text,values);signal.throwIfAborted();return result.rows;}
    catch(error){if(signal.aborted)signal.throwIfAborted();if(error instanceof ProjectApplicationError)throw error;fail('STORAGE_FAILED',operation);}
  }
  private async frame(reference:AnchorCastingTaskReference,taskId:string,binding:CastingConnectionBinding,signal:AbortSignal){
    if(reference.tenantId!==this.tenantId||reference.projectKey!==binding.projectKey||castingTaskId(reference)!==taskId)fail('CONFLICT','original reference scope');
    return projectCommandTransaction(this.pool,'casting reference original source',async client=>{
      const key=sourceKey(reference),record=await readCastingPreparationInTransaction(client,key),launch=await readCastingLaunchInTransaction(client,key);signal.throwIfAborted();
      if(!record||!launch)fail('NOT_FOUND','original preparation and launch');originalCastingLaunch(launch.receipt,record);
      if(!same(launch.receipt.reference,reference)||record.recordDigest!==reference.recordDigest||record.preparation.digest!==reference.preparationDigest||record.execution.profileDigest!==binding.profileDigest||record.preparation.profile.connectionId!==binding.connectionId||!same(record.preparation.profile.mode,binding.mode))fail('CONFLICT','original preparation and connection');
      const tasks=await client.query<{workflow:string;version:number;input:unknown;max_attempts:number;status:string;owner:string|null;live:boolean}>('SELECT workflow,version,input,max_attempts,status,owner,COALESCE(lease_until>clock_timestamp(),false) AS live FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2',[this.tenantId,taskId]),task=tasks.rows[0];
      if(tasks.rows.length!==1||!task||task.workflow!==ANCHOR_CASTING_WORKFLOW||task.version!==ANCHOR_CASTING_WORKFLOW_VERSION||task.max_attempts!==1||task.status!=='running'||task.owner===null||task.live!==true||!same(task.input,reference))fail('CONFLICT','live original task');
      const connections=await client.query<{kind:string;status:string;output:unknown}>("SELECT kind,status,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key='casting.connection'",[this.tenantId,taskId]),connection=connections.rows[0];signal.throwIfAborted();
      if(connections.rows.length!==1||!connection||connection.kind!=='replayable'||connection.status!=='completed'||!same(connection.output,binding))fail('CONFLICT','journalled original physical connection');return record;
    });
  }
  private async inputs(reference:AnchorCastingTaskReference,record:CastingRecord,binding:CastingConnectionBinding,signal:AbortSignal){
    const resolved=await this.resolve(reference,record,signal),actual=this.binding(captureProjectCommand(CastingConnectionBindingSchema,resolved.binding,'casting reference resolved connection',16_384));
    if(!same(actual,binding))fail('CONFLICT','physical connection changed');return new ComfyImageInputs(resolved.transport);
  }
  private async nativeAsset(reference:AnchorCastingTaskReference,record:CastingRecord,plan:z.infer<typeof Reference>,signal:AbortSignal){
    return projectCommandTransaction(this.pool,'casting exact original asset declaration',async client=>{
      const source=record.preparation.source,snapshots=await client.query<{package:unknown}>('SELECT package FROM camery_versioning.snapshots WHERE tenant_id=$1 AND project_id=$2 AND revision=$3',[reference.nativeTenantId,reference.nativeProjectId,source.snapshotRevision]);signal.throwIfAborted();
      if(snapshots.rows.length!==1||hash(snapshots.rows[0]!.package,67_108_864)!==source.packageDigest)fail('STORAGE_FAILED','original adopted snapshot digest');
      const snapshot=captureProjectCommand(StoryboardPackageV09,snapshots.rows[0]!.package,'casting original native snapshot',67_108_864);
      if(snapshot.project.id!==reference.nativeProjectId||snapshot.package_id!==source.packageId||snapshot.revision.number!==source.snapshotRevision||snapshot.revision.status!=='adopted')fail('STORAGE_FAILED','native snapshot identity');
      let asset=snapshot.assets.find(value=>value.id===plan.asset.assetId&&value.version===plan.asset.assetVersion);
      if(!asset){
        const history=await client.query<{snapshot_revision:string;record:unknown}>('SELECT snapshot_revision::text,record FROM camery_versioning.object_revisions WHERE tenant_id=$1 AND project_id=$2 AND object_id=$3 AND version=$4',[reference.nativeTenantId,reference.nativeProjectId,plan.asset.assetId,plan.asset.assetVersion]);signal.throwIfAborted();
        if(history.rows.length!==1)fail('NOT_FOUND','exact retained asset history');const row=history.rows[0]!,old=captureProjectCommand(Historical,row.record,'casting retained native asset',65_536);
        if(old.object_id!==plan.asset.assetId||old.version!==plan.asset.assetVersion||String(old.snapshot_revision)!==row.snapshot_revision||old.snapshot_revision>source.snapshotRevision)fail('STORAGE_FAILED','retained asset history identity');asset=old.value;
      }
      if(asset.id!==plan.asset.assetId||asset.version!==plan.asset.assetVersion||asset.status!=='ready'||asset.media_type!=='image'||plan.asset.mediaType!=='image'||asset.file.sha256!==plan.asset.sha256||asset.file.mime_type!==mime(plan))fail('CONFLICT','pinned ready image bytes declaration');return asset;
    });
  }
  private call(taskId:string,plan:z.infer<typeof Reference>,binding:CastingConnectionBinding,signal:AbortSignal):CallContext{return {tenantId:this.tenantId,connectionId:binding.connectionId,modeDigest:binding.mode.digest,idempotencyKey:`${taskId}-reference-${plan.rank}`,signal};}
  private async image(bytes:Uint8Array,plan:z.infer<typeof Reference>,signal:AbortSignal){
    if(!(bytes instanceof Uint8Array)||bytes.byteLength===0||bytes.byteLength>67_108_864||sha(bytes)!==plan.asset.sha256)fail('CONFLICT','actual input SHA or byte limit');
    const image=captureProjectCommand(CastingImageProbeSchema,await this.probe(new Uint8Array(bytes),signal),'casting actual reference image',1024);if(image.mime!==mime(plan))fail('CONFLICT','actual input MIME');return image;
  }
  async stage(input:Parameters<CastingExecutionPorts['references']['stage']>[0],signal:AbortSignal):Promise<CastingReferenceTransfer>{
    const request=captureProjectCommand(Stage,input,'casting original reference transfer',32_768),binding=this.binding(request.binding);signal.throwIfAborted();
    const record=await this.frame(request.reference,request.taskId,binding,signal),plan=record.preparation.references[request.asset.rank];if(!plan||!same(plan,request.asset))fail('CONFLICT','frozen input slot');
    const inputs=await this.inputs(request.reference,record,binding,signal),call=this.call(request.taskId,plan,binding,signal);
    let remote=await inputs.read(plan.plannedInputName,call);
    if(remote===null){
      const asset=await this.nativeAsset(request.reference,record,plan,signal),bytes=await this.readFile(request.reference,asset,signal);await this.image(bytes,plan,signal);
      await inputs.upload({filename:plan.plannedInputName,contentType:mime(plan),bytes},call);
      remote=await inputs.read(plan.plannedInputName,call);if(remote===null)fail('NOT_FOUND','uploaded input unavailable');
    }
    const image=await this.image(remote.bytes,plan,signal),body={taskId:request.taskId,asset:plan.asset,slot:plan.slot,bindingDigest:binding.digest,plannedInputName:plan.plannedInputName,sha256:plan.asset.sha256,bytes:remote.bytes.byteLength,image};signal.throwIfAborted();
    return checked(CastingReferenceTransferSchema,{...body,digest:hash(body)});
  }
  async assertAvailable(input:CastingReferenceTransfer,bindingInput:CastingConnectionBinding,signal:AbortSignal):Promise<void>{
    const transfer=checked(CastingReferenceTransferSchema,input),binding=this.binding(bindingInput);signal.throwIfAborted();if(transfer.bindingDigest!==binding.digest)fail('CONFLICT','original transfer connection');
    const launches=await this.rows<{record:unknown}>('SELECT record FROM camery_anchor_casting.launches WHERE tenant_id=$1 AND project_key=$2 AND task_id=$3',[this.tenantId,binding.projectKey,transfer.taskId],'original transfer launch read',signal);
    if(launches.length!==1)fail('NOT_FOUND','original transfer launch');const launch=captureCastingLaunch(launches[0]!.record),reference=launch.receipt.reference,record=await this.frame(reference,transfer.taskId,binding,signal),plan=record.preparation.references.find(value=>value.slot===transfer.slot);
    if(!plan||!same(plan.asset,transfer.asset)||plan.plannedInputName!==transfer.plannedInputName||transfer.sha256!==plan.asset.sha256)fail('CONFLICT','original staged asset');
    const steps=await this.rows<{kind:string;status:string;output:unknown}>('SELECT kind,status,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key=$3',[this.tenantId,transfer.taskId,`casting.reference.${plan.rank}`],'completed transfer journal read',signal),step=steps[0];
    if(steps.length!==1||!step||step.kind!=='replayable'||step.status!=='completed'||!same(step.output,transfer))fail('CONFLICT','actual completed transfer journal');
    const inputs=await this.inputs(reference,record,binding,signal),remote=await inputs.read(plan.plannedInputName,this.call(transfer.taskId,plan,binding,signal));if(remote===null)fail('NOT_FOUND','staged input no longer available');
    const image=await this.image(remote.bytes,plan,signal);if(remote.bytes.byteLength!==transfer.bytes||!same(image,transfer.image))fail('CONFLICT','staged input bytes or metadata changed');signal.throwIfAborted();
  }
}
