import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {stepIdempotencyKey} from '@camery/durable';
import {VersionPersistenceError} from '@camery/versioning/node';
import {StoryboardPackageV09,ChangeSetV09,type ChangeSetV09 as NativeChange} from '@camery/ir/anchor-native-schema';
import {VoiceCastingSelectionCommandSchema,VoiceCastingSelectionEvidenceSchema,VOICE_CASTING_SELECTION_COMMAND_BYTES,VOICE_CASTING_SELECTION_EVIDENCE_BYTES,type VoiceCastingSelectionCommand,type VoiceCastingSelectionEvidence} from '@camery/ir/voice-casting-selection';
import {VoiceCastingSelectionIdentitiesSchema,prepareNativeVoiceCastingSelection,type VoiceCastingSelectionIdentities} from '@camery/ir/voice-casting-native-prepare';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingRecordKeySchema,type VoiceCastingRecordKey} from './voice-casting-record.js';
import {readVoiceCastingPreparationInTransaction} from './voice-casting-store.js';
import {readVoiceCastingLaunchInTransaction} from './voice-casting-launch-store.js';
import {originalVoiceCastingLaunch,voiceCastingTaskId} from './voice-casting-launch-record.js';
import {VoiceCastingArchiveSchema} from './voice-casting-execution.js';
import {LocalVoiceCastingMaterializationFiles} from './voice-casting-materialization-files.js';
import {PostgresVoiceCastingMaterializer} from './voice-casting-materialization.js';
import type {VoiceCastingReferenceFiles} from './voice-casting-reference-files.js';

const hash=(value:unknown,maximumBytes=1_048_576)=>projectCommandDigest(value,maximumBytes,'voice native selection source');
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
const WriteVersion=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export interface VoiceCastingSelectionPreparationInput{key:VoiceCastingRecordKey;command:VoiceCastingSelectionCommand;head:unknown;writeVersion:number;identities:VoiceCastingSelectionIdentities}
export interface VoiceCastingSelectionAdoptionInput{key:VoiceCastingRecordKey;evidence:VoiceCastingSelectionEvidence;request:NativeChange}

/** Trusted Project host adapter. Public commands cannot supply the head, identity authority, file proof or guard client. */
export class PostgresVoiceCastingNativeSelection{
  private readonly tenantId:string;
  private readonly materialize:PostgresVoiceCastingMaterializer['materialize'];
  private readonly assertFile:LocalVoiceCastingMaterializationFiles['assertAvailable'];
  constructor(private readonly pool:Pool,tenantId:string,files:VoiceCastingReferenceFiles){
    this.tenantId=captureProjectCommand(VoiceCastingRecordKeySchema.shape.tenantId,tenantId,'voice selection business tenant',1024);
    const published=new LocalVoiceCastingMaterializationFiles(files),materializer=new PostgresVoiceCastingMaterializer(pool,this.tenantId,published);this.materialize=materializer.materialize.bind(materializer);this.assertFile=published.assertAvailable.bind(published);
  }
  private capture(keyInput:VoiceCastingRecordKey,commandInput:VoiceCastingSelectionCommand){
    const key=captureProjectCommand(VoiceCastingRecordKeySchema,keyInput,'voice native selection owner',4096),command=captureProjectCommand(VoiceCastingSelectionCommandSchema,commandInput,'voice native selection command',VOICE_CASTING_SELECTION_COMMAND_BYTES),ref=command.materialization.reference;
    if(key.tenantId!==this.tenantId||ref.tenantId!==key.tenantId||ref.projectKey!==key.projectKey||ref.subjectId!==key.subjectId||ref.authorId!==key.authorId||ref.nativeTenantId!==key.target.tenantId||ref.nativeProjectId!==key.target.projectId||ref.preparationId!==key.preparationId||command.expectedProjectId!==key.target.projectId)throw new ProjectApplicationError('CONFLICT','voice native selection trusted owner');return {key,command};
  }
  private async original(client:PoolClient,key:VoiceCastingRecordKey,command:VoiceCastingSelectionCommand){
    const record=await readVoiceCastingPreparationInTransaction(client,key),launch=await readVoiceCastingLaunchInTransaction(client,key),ref=command.materialization.reference;
    if(!record||!launch)throw new ProjectApplicationError('NOT_FOUND','voice native selection original preparation and launch');originalVoiceCastingLaunch(launch.receipt,record);
    if(!same(launch.receipt.reference,ref)||record.recordDigest!==ref.recordDigest||record.preparation.digest!==ref.preparationDigest)throw new ProjectApplicationError('CONFLICT','voice native selection original digests');
    return record;
  }
  async prepare(input:VoiceCastingSelectionPreparationInput){
    const {key,command}=this.capture(input.key,input.command),head=captureProjectCommand(StoryboardPackageV09,input.head,'voice selection adopted native head',67_108_864),writeVersion=captureProjectCommand(WriteVersion,input.writeVersion,'voice selection native write version',1024),identities=captureProjectCommand(VoiceCastingSelectionIdentitiesSchema,input.identities,'voice selection native operation identities',2048);
    if(head.project.id!==key.target.projectId||head.revision.number!==command.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','voice selection native snapshot');if(writeVersion!==command.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','voice selection native write version');
    const record=await projectCommandTransaction(this.pool,'voice selection original immutable source',client=>this.original(client,key,command));
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),300_000);
    try{
      const materialization=await this.materialize(command.materialization,controller.signal),prepared=prepareNativeVoiceCastingSelection({head,preparation:record.preparation,materialization,command,identities,authorId:key.authorId});
      const evidence=captureProjectCommand(VoiceCastingSelectionEvidenceSchema,{contractVersion:1,command,materialization,basePackageDigest:hash(head,67_108_864)},'voice selection private native evidence',VOICE_CASTING_SELECTION_EVIDENCE_BYTES);return {request:prepared.request,evidence,retainedSources:record.preparation.context.source.retainedSources};
    }finally{clearTimeout(timer);}
  }
  /** Caller owns the adoption transaction. No begin/commit, second pool, task lock, model request or file publication here. */
  async assertForAdoption(client:PoolClient,input:VoiceCastingSelectionAdoptionInput):Promise<void>{
    const nativeProject=input.key.target.projectId,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
    try{
      const evidence=captureProjectCommand(VoiceCastingSelectionEvidenceSchema,input.evidence,'voice selection adopted source evidence',VOICE_CASTING_SELECTION_EVIDENCE_BYTES),{key,command}=this.capture(input.key,evidence.command),request=captureProjectCommand(ChangeSetV09,input.request,'voice original native selection request',524_288);
      if(!same(evidence.materialization.command,command.materialization)||request.ops.length!==3)throw new ProjectApplicationError('CONFLICT','voice selection indivisible original request');
      const record=await this.original(client,key,command),ref=command.materialization.reference,taskId=voiceCastingTaskId(ref),candidate=record.preparation.candidates.find(row=>row.id===command.materialization.candidateId);if(!candidate)throw new ProjectApplicationError('CONFLICT','voice selection original candidate');
      const archiveKey=`voice.candidate.${candidate.index}.archive`,rows=await client.query<{project_key:string;preparation_id:string;receipt:unknown;receipt_digest:string;media_sha256:string;media_bytes:number;kind:string;status:string;output:unknown;idempotency_key:string}>('SELECT a.project_key,a.preparation_id,a.receipt,a.receipt_digest,a.media_sha256,a.media_bytes,s.kind,s.status,s.output,s.idempotency_key FROM camery_voice_casting.media_archives a JOIN camery_durable.steps s ON s.tenant_id=a.tenant_id AND s.task_id=a.task_id AND s.step_key=$4 WHERE a.tenant_id=$1 AND a.task_id=$2 AND a.candidate_id=$3',[key.tenantId,taskId,candidate.id,archiveKey]),row=rows.rows[0];
      if(rows.rows.length!==1||!row)throw new ProjectApplicationError('NOT_FOUND','voice selection original completed archive');
      const archive=captureProjectCommand(VoiceCastingArchiveSchema,row.receipt,'voice native selected archive',32_768),{digest,...body}=archive,material=evidence.materialization;
      if(row.project_key!==key.projectKey||row.preparation_id!==key.preparationId||row.kind!=='external'||row.status!=='completed'||row.idempotency_key!==stepIdempotencyKey({tenantId:key.tenantId,taskId},archiveKey)||!same(row.output,archive)||digest!==row.receipt_digest||digest!==command.materialization.archiveDigest||digest!==hash(body)||archive.taskId!==taskId||archive.candidateId!==candidate.id||archive.requestDigest!==candidate.requestDigest||!same(archive.reference,ref)||archive.specification!=='matched'||row.media_sha256!==archive.media.sha256||row.media_bytes!==archive.media.bytes||material.file.sha256!==archive.media.sha256||material.file.mime_type!=='audio/wav'||material.bytes!==archive.media.bytes||!same(material.audio,archive.media.audio)||archive.reasons.length!==0)throw new ProjectApplicationError('CONFLICT','voice selected actual archive evidence');
      const snapshots=await client.query<{package:unknown}>('SELECT package FROM camery_versioning.snapshots WHERE tenant_id=$1 AND project_id=$2 AND revision=$3',[key.target.tenantId,key.target.projectId,command.expectedSnapshotRevision]);if(snapshots.rows.length!==1)throw new ProjectApplicationError('NOT_FOUND','voice selection original candidate base');
      const head=captureProjectCommand(StoryboardPackageV09,snapshots.rows[0]!.package,'voice selection actual immutable native base',67_108_864);if(hash(head,67_108_864)!==evidence.basePackageDigest)throw new ProjectApplicationError('CONFLICT','voice selection immutable base digest');
      const identities={changeId:request.id,assetOperationId:request.ops[0]!.op_id,targetOperationId:request.ops[1]!.op_id,lockOperationId:request.ops[2]!.op_id},compiled=prepareNativeVoiceCastingSelection({head,preparation:record.preparation,materialization:material,command,identities,authorId:key.authorId});
      if(hash(compiled.request,524_288)!==hash(request,524_288))throw new ProjectApplicationError('CONFLICT','voice selection complete operation bundle');
      const native=await client.query<{request:unknown}>('SELECT record->\'request\' AS request FROM camery_versioning.changes WHERE tenant_id=$1 AND project_id=$2 AND change_id=$3',[key.target.tenantId,key.target.projectId,request.id]);if(native.rows.length!==1||hash(native.rows[0]!.request,524_288)!==hash(request,524_288))throw new ProjectApplicationError('CONFLICT','voice selection actual native candidate request');
      await this.assertFile(material,controller.signal);controller.signal.throwIfAborted();
    }catch{throw new VersionPersistenceError('ADOPTION_SOURCE_CASTING_UNAVAILABLE','voice original selection and project file',nativeProject);}
    finally{clearTimeout(timer);}
  }
}
