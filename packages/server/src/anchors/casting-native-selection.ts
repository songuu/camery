import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {stepIdempotencyKey} from '@camery/durable';
import {VersionPersistenceError} from '@camery/versioning/node';
import {StoryboardPackageV09,ChangeSetV09,type ChangeSetV09 as NativeChange} from '@camery/ir/anchor-native-schema';
import {CastingSelectionCommandSchema,CastingSelectionEvidenceSchema,CASTING_SELECTION_COMMAND_BYTES,CASTING_SELECTION_EVIDENCE_BYTES,type CastingSelectionCommand,type CastingSelectionEvidence} from '@camery/ir/anchor-casting-selection';
import {CastingSelectionIdentitiesSchema,prepareNativeCastingSelection,type CastingSelectionIdentities} from '@camery/ir/anchor-casting-native-prepare';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CastingRecordKeySchema,type CastingRecordKey} from './casting-record.js';
import {readCastingPreparationInTransaction} from './casting-store.js';
import {readCastingLaunchInTransaction} from './casting-launch-store.js';
import {originalCastingLaunch,castingTaskId} from './casting-launch-record.js';
import {CastingArchiveSchema} from './casting-execution.js';
import {LocalCastingMaterializationFiles} from './casting-materialization-files.js';
import {PostgresCastingMaterializer} from './casting-materialization.js';
import type {CastingReferenceFiles} from './casting-reference-files.js';

const hash=(value:unknown,maximumBytes=1_048_576)=>projectCommandDigest(value,maximumBytes,'casting native selection source');
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
const WriteVersion=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export interface CastingSelectionPreparationInput{key:CastingRecordKey;command:CastingSelectionCommand;head:unknown;writeVersion:number;identities:CastingSelectionIdentities}
export interface CastingSelectionAdoptionInput{key:CastingRecordKey;evidence:CastingSelectionEvidence;request:NativeChange}

/** Trusted Project host adapter. Public commands cannot supply the head, identity authority, file proof or guard client. */
export class PostgresCastingNativeSelection{
  private readonly tenantId:string;
  private readonly materialize:PostgresCastingMaterializer['materialize'];
  private readonly assertFile:LocalCastingMaterializationFiles['assertAvailable'];
  constructor(private readonly pool:Pool,tenantId:string,files:CastingReferenceFiles){
    this.tenantId=captureProjectCommand(CastingRecordKeySchema.shape.tenantId,tenantId,'casting selection business tenant',1024);
    const published=new LocalCastingMaterializationFiles(files),materializer=new PostgresCastingMaterializer(pool,this.tenantId,published);this.materialize=materializer.materialize.bind(materializer);this.assertFile=published.assertAvailable.bind(published);
  }
  private capture(keyInput:CastingRecordKey,commandInput:CastingSelectionCommand){
    const key=captureProjectCommand(CastingRecordKeySchema,keyInput,'casting native selection owner',4096),command=captureProjectCommand(CastingSelectionCommandSchema,commandInput,'casting native selection command',CASTING_SELECTION_COMMAND_BYTES),ref=command.materialization.reference;
    if(key.tenantId!==this.tenantId||ref.tenantId!==key.tenantId||ref.projectKey!==key.projectKey||ref.subjectId!==key.subjectId||ref.authorId!==key.authorId||ref.nativeTenantId!==key.target.tenantId||ref.nativeProjectId!==key.target.projectId||ref.preparationId!==key.preparationId||command.expectedProjectId!==key.target.projectId)throw new ProjectApplicationError('CONFLICT','casting native selection trusted owner');return {key,command};
  }
  private async original(client:PoolClient,key:CastingRecordKey,command:CastingSelectionCommand){
    const record=await readCastingPreparationInTransaction(client,key),launch=await readCastingLaunchInTransaction(client,key),ref=command.materialization.reference;
    if(!record||!launch)throw new ProjectApplicationError('NOT_FOUND','casting native selection original preparation and launch');originalCastingLaunch(launch.receipt,record);
    if(!same(launch.receipt.reference,ref)||record.recordDigest!==ref.recordDigest||record.preparation.digest!==ref.preparationDigest)throw new ProjectApplicationError('CONFLICT','casting native selection original digests');
    if(!!record.preparation.source.appearance!==(command.appearanceReferenceId!==undefined))throw new ProjectApplicationError('CONFLICT','casting complete appearance reference command');return record;
  }
  async prepare(input:CastingSelectionPreparationInput){
    const {key,command}=this.capture(input.key,input.command),head=captureProjectCommand(StoryboardPackageV09,input.head,'casting selection adopted native head',67_108_864),writeVersion=captureProjectCommand(WriteVersion,input.writeVersion,'casting selection native write version',1024),identities=captureProjectCommand(CastingSelectionIdentitiesSchema,input.identities,'casting selection native operation identities',2048);
    if(head.project.id!==key.target.projectId||head.revision.number!==command.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','casting selection native snapshot');if(writeVersion!==command.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','casting selection native write version');
    if((command.appearanceReferenceId!==undefined)!==(identities.appearanceReferenceOperationId!==undefined)||(command.appearanceReferenceId!==undefined)!==(identities.appearanceOperationId!==undefined))throw new ProjectApplicationError('CONFLICT','casting complete appearance operation identities');
    const record=await projectCommandTransaction(this.pool,'casting selection original immutable source',client=>this.original(client,key,command));
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),300_000);
    try{
      const materialization=await this.materialize(command.materialization,controller.signal),prepared=prepareNativeCastingSelection({head,preparation:record.preparation,materialization,command,identities,authorId:key.authorId});
      const evidence=captureProjectCommand(CastingSelectionEvidenceSchema,{contractVersion:1,command,materialization,basePackageDigest:hash(head,67_108_864)},'casting selection private native evidence',CASTING_SELECTION_EVIDENCE_BYTES);return {request:prepared.request,evidence,retainedSources:record.preparation.source.retainedSources};
    }finally{clearTimeout(timer);}
  }
  /** Caller owns the adoption transaction. No begin/commit, second pool, task lock, model request or file publication here. */
  async assertForAdoption(client:PoolClient,input:CastingSelectionAdoptionInput):Promise<void>{
    const nativeProject=input.key.target.projectId,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
    try{
      const evidence=captureProjectCommand(CastingSelectionEvidenceSchema,input.evidence,'casting selection adopted source evidence',CASTING_SELECTION_EVIDENCE_BYTES),{key,command}=this.capture(input.key,evidence.command),request=captureProjectCommand(ChangeSetV09,input.request,'casting original native selection request',524_288);
      if(!same(evidence.materialization.command,command.materialization)||request.ops.length!==(command.appearanceReferenceId?5:3))throw new ProjectApplicationError('CONFLICT','casting selection indivisible original request');
      const record=await this.original(client,key,command),ref=command.materialization.reference,taskId=castingTaskId(ref),candidate=record.preparation.candidates.find(row=>row.id===command.materialization.candidateId);if(!candidate)throw new ProjectApplicationError('CONFLICT','casting selection original candidate');
      const archiveKey=`casting.candidate.${candidate.index}.archive`,rows=await client.query<{project_key:string;preparation_id:string;receipt:unknown;receipt_digest:string;media_sha256:string;media_bytes:number;kind:string;status:string;output:unknown;idempotency_key:string}>('SELECT a.project_key,a.preparation_id,a.receipt,a.receipt_digest,a.media_sha256,a.media_bytes,s.kind,s.status,s.output,s.idempotency_key FROM camery_anchor_casting.media_archives a JOIN camery_durable.steps s ON s.tenant_id=a.tenant_id AND s.task_id=a.task_id AND s.step_key=$4 WHERE a.tenant_id=$1 AND a.task_id=$2 AND a.candidate_id=$3',[key.tenantId,taskId,candidate.id,archiveKey]),row=rows.rows[0];
      if(rows.rows.length!==1||!row)throw new ProjectApplicationError('NOT_FOUND','casting selection original completed archive');
      const archive=captureProjectCommand(CastingArchiveSchema,row.receipt,'casting native selected archive',32_768),{digest,...body}=archive,material=evidence.materialization;
      if(row.project_key!==key.projectKey||row.preparation_id!==key.preparationId||row.kind!=='external'||row.status!=='completed'||row.idempotency_key!==stepIdempotencyKey({tenantId:key.tenantId,taskId},archiveKey)||!same(row.output,archive)||digest!==row.receipt_digest||digest!==command.materialization.archiveDigest||digest!==hash(body)||archive.taskId!==taskId||archive.candidateId!==candidate.id||archive.requestDigest!==candidate.requestDigest||!same(archive.reference,ref)||archive.specification!=='matched'||row.media_sha256!==archive.media.sha256||row.media_bytes!==archive.media.bytes||material.file.sha256!==archive.media.sha256||material.file.mime_type!==archive.media.image.mime||material.bytes!==archive.media.bytes||!same(material.image,archive.media.image))throw new ProjectApplicationError('CONFLICT','casting selected actual archive evidence');
      const snapshots=await client.query<{package:unknown}>('SELECT package FROM camery_versioning.snapshots WHERE tenant_id=$1 AND project_id=$2 AND revision=$3',[key.target.tenantId,key.target.projectId,command.expectedSnapshotRevision]);if(snapshots.rows.length!==1)throw new ProjectApplicationError('NOT_FOUND','casting selection original candidate base');
      const head=captureProjectCommand(StoryboardPackageV09,snapshots.rows[0]!.package,'casting selection actual immutable native base',67_108_864);if(hash(head,67_108_864)!==evidence.basePackageDigest)throw new ProjectApplicationError('CONFLICT','casting selection immutable base digest');
      const identities={changeId:request.id,assetOperationId:request.ops[0]!.op_id,targetOperationId:request.ops[1]!.op_id,lockOperationId:request.ops[2]!.op_id,...(command.appearanceReferenceId?{appearanceReferenceOperationId:request.ops[3]!.op_id,appearanceOperationId:request.ops[4]!.op_id}:{})},compiled=prepareNativeCastingSelection({head,preparation:record.preparation,materialization:material,command,identities,authorId:key.authorId});
      if(hash(compiled.request,524_288)!==hash(request,524_288))throw new ProjectApplicationError('CONFLICT','casting selection complete operation bundle');
      const native=await client.query<{request:unknown}>('SELECT record->\'request\' AS request FROM camery_versioning.changes WHERE tenant_id=$1 AND project_id=$2 AND change_id=$3',[key.target.tenantId,key.target.projectId,request.id]);if(native.rows.length!==1||hash(native.rows[0]!.request,524_288)!==hash(request,524_288))throw new ProjectApplicationError('CONFLICT','casting selection actual native candidate request');
      await this.assertFile(material,controller.signal);controller.signal.throwIfAborted();
    }catch{throw new VersionPersistenceError('ADOPTION_SOURCE_CASTING_UNAVAILABLE','casting original selection and project file',nativeProject);}
    finally{clearTimeout(timer);}
  }
}
