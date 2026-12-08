import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {VersionPersistenceError} from '@camery/versioning/node';
import {AnchorNativePreparationError} from '@camery/ir/anchor-native-prepare';
import {StoryboardPackageV09,ChangeSetV09,type ChangeSetV09 as NativeChange} from '@camery/ir/anchor-native-schema';
import {AppearanceNativePrepareCommandSchema,AppearanceNativeEvidenceSchema,AppearanceNativeIdentitiesSchema,APPEARANCE_NATIVE_COMMAND_BYTES,APPEARANCE_NATIVE_EVIDENCE_BYTES,APPEARANCE_NATIVE_REQUEST_BYTES,prepareNativeAppearanceReview,assertAppearanceNativeSource,type AppearanceNativePrepareCommand,type AppearanceNativeEvidence} from '@camery/ir/appearance-native-prepare';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {AppearanceRecognitionKeySchema,type AppearanceRecognitionKey} from './appearance-recognition-record.js';
import {appearanceRecognitionReferenceKey} from './appearance-recognition-result.js';
import {readReviewedAppearanceOrigin} from './appearance-native-source.js';

const hash=(input:unknown,bytes=1_310_720)=>projectCommandDigest(input,bytes,'appearance native original evidence'),WriteVersion=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export interface AppearanceNativePreparationInput{key:AppearanceRecognitionKey;command:AppearanceNativePrepareCommand;head:unknown;writeVersion:number;newId:()=>string}
export interface AppearanceNativeAdoptionInput{key:AppearanceRecognitionKey;evidence:AppearanceNativeEvidence;request:NativeChange}
/** API preparation uses the owned pool; adoption uses only its caller's client and immutable origin rows. */
export class PostgresAppearanceNativeSelection{
  private readonly tenantId:string;
  constructor(private readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(AppearanceRecognitionKeySchema.shape.tenantId,tenantId,'appearance native configured tenant',1024);}
  private capture(keyInput:AppearanceRecognitionKey,commandInput:AppearanceNativePrepareCommand){
    const key=captureProjectCommand(AppearanceRecognitionKeySchema,keyInput,'appearance native trusted owner',4096),command=captureProjectCommand(AppearanceNativePrepareCommandSchema,commandInput,'appearance native complete command',APPEARANCE_NATIVE_COMMAND_BYTES);
    if(key.tenantId!==this.tenantId||hash(key)!==hash(appearanceRecognitionReferenceKey(command.reference))||command.expectedProjectId!==key.target.projectId)throw new ProjectApplicationError('CONFLICT','appearance native original trusted owner');return {key,command};
  }
  async prepare(input:AppearanceNativePreparationInput){
    const {key,command}=this.capture(input.key,input.command),head=captureProjectCommand(StoryboardPackageV09,input.head,'appearance native adopted base',67_108_864),writeVersion=captureProjectCommand(WriteVersion,input.writeVersion,'appearance native base write version',1024),newId=input.newId.bind(input);
    if(head.project.id!==key.target.projectId||head.revision.number!==command.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','appearance native exact candidate base');if(writeVersion!==command.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','appearance native exact write base');
    const origin=await projectCommandTransaction(this.pool,'appearance reviewed immutable candidate origin',client=>readReviewedAppearanceOrigin(client,command)),identities=captureProjectCommand(AppearanceNativeIdentitiesSchema,{changeId:newId(),operationIds:origin.review.review.plan.variants.map(()=>newId())},'appearance native complete identities',4096),compiled=prepareNativeAppearanceReview({head,source:origin.run.run.source,plan:origin.review.review.plan,command,identities,authorId:key.authorId});
    const evidence=captureProjectCommand(AppearanceNativeEvidenceSchema,{contractVersion:1,command,reviewRecordDigest:origin.review.recordDigest,basePackageDigest:hash(head,67_108_864)},'appearance native private source evidence',APPEARANCE_NATIVE_EVIDENCE_BYTES);return {request:compiled.request,evidence};
  }
  /** Read-only projection against the exact head already displayed by the caller, including negative membership changes. */
  async isCurrent(input:{key:AppearanceRecognitionKey;evidence:AppearanceNativeEvidence;head:unknown}):Promise<boolean>{
    const evidence=captureProjectCommand(AppearanceNativeEvidenceSchema,input.evidence,'appearance native read source evidence',APPEARANCE_NATIVE_EVIDENCE_BYTES),{command}=this.capture(input.key,evidence.command),head=captureProjectCommand(StoryboardPackageV09,input.head,'appearance native displayed head',67_108_864);
    const origin=await projectCommandTransaction(this.pool,'appearance native read-only source state',client=>readReviewedAppearanceOrigin(client,command));if(origin.review.recordDigest!==evidence.reviewRecordDigest)throw new ProjectApplicationError('CONFLICT','appearance native read-only original review');
    try{assertAppearanceNativeSource(head,origin.run.run.source);return true;}catch(problem){if(problem instanceof AnchorNativePreparationError&&problem.code==='STALE_SOURCE')return false;throw problem;}
  }
  /** One native transaction. No task/source row locks, pool checkout, model, file write or settlement. */
  async assertForAdoption(client:PoolClient,input:AppearanceNativeAdoptionInput):Promise<void>{
    const projectId=input.key.target.projectId;
    try{
      const evidence=captureProjectCommand(AppearanceNativeEvidenceSchema,input.evidence,'appearance native adoption evidence',APPEARANCE_NATIVE_EVIDENCE_BYTES),{key,command}=this.capture(input.key,evidence.command),request=captureProjectCommand(ChangeSetV09,input.request,'appearance native original request',APPEARANCE_NATIVE_REQUEST_BYTES),origin=await readReviewedAppearanceOrigin(client,command);
      if(origin.review.recordDigest!==evidence.reviewRecordDigest)throw new ProjectApplicationError('CONFLICT','appearance native immutable human review digest');
      const bases=await client.query<{package:unknown}>('SELECT package FROM camery_versioning.snapshots WHERE tenant_id=$1 AND project_id=$2 AND revision=$3',[key.target.tenantId,key.target.projectId,command.expectedSnapshotRevision]);if(bases.rows.length!==1)throw new ProjectApplicationError('NOT_FOUND','appearance native immutable base snapshot');const base=captureProjectCommand(StoryboardPackageV09,bases.rows[0]!.package,'appearance native actual immutable base',67_108_864);
      if(hash(base,67_108_864)!==evidence.basePackageDigest)throw new ProjectApplicationError('CONFLICT','appearance native immutable base digest');
      const compiled=prepareNativeAppearanceReview({head:base,source:origin.run.run.source,plan:origin.review.review.plan,command,identities:{changeId:request.id,operationIds:request.ops.map(op=>op.op_id)},authorId:key.authorId});if(hash(compiled.request)!==hash(request))throw new ProjectApplicationError('CONFLICT','appearance native complete reviewed operation bundle');
      const changes=await client.query<{request:unknown}>('SELECT record->\'request\' AS request FROM camery_versioning.changes WHERE tenant_id=$1 AND project_id=$2 AND change_id=$3',[key.target.tenantId,key.target.projectId,request.id]);if(changes.rows.length!==1||hash(changes.rows[0]!.request)!==hash(request))throw new ProjectApplicationError('CONFLICT','appearance native actual submitted request');
      // Only the native project row is locked; no task -> native reverse lock chain. This remains held through adoption.
      const current=await client.query<{package:unknown}>('SELECT s.package FROM camery_versioning.projects v JOIN camery_versioning.snapshots s ON s.tenant_id=v.tenant_id AND s.project_id=v.project_id AND s.revision=v.head_revision WHERE v.tenant_id=$1 AND v.project_id=$2 FOR UPDATE OF v',[key.target.tenantId,key.target.projectId]);if(current.rows.length!==1)throw new ProjectApplicationError('NOT_FOUND','appearance native current adopted source');assertAppearanceNativeSource(current.rows[0]!.package,origin.run.run.source);
    }catch{throw new VersionPersistenceError('ADOPTION_SOURCE_APPEARANCE_UNAVAILABLE','appearance original reviewed proposal and complete current script scope',projectId);}
  }
}
