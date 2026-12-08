import {authorize,parseIdentity} from '@camery/access';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import type {StoryboardPackage} from '@camery/ir';
import {AppearanceRecognitionQuerySchema,AppearanceRecognitionContextSchema,APPEARANCE_RECOGNITION_QUERY_BYTES,APPEARANCE_RECOGNITION_CONTEXT_BYTES,AppearanceRecognitionError} from '@camery/ir/appearance-recognition';
import {projectAppearanceRecognitionContext} from '@camery/ir/appearance-recognition-context';
import {captureAppearanceRecognitionSource} from '@camery/script/appearance/node';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';

/** Shared by actual read preparation and transactional launch; callers must establish native authority before use. */
export function createAppearanceRecognitionSource(input:{head:StoryboardPackage;command:unknown;tenantId:string;projectKey:string;subjectId:string;nativeTenantId:string}){
  const command=captureProjectCommand(AppearanceRecognitionQuerySchema,input.command,'appearance recognition original source command',APPEARANCE_RECOGNITION_QUERY_BYTES),context=captureProjectCommand(AppearanceRecognitionContextSchema,projectAppearanceRecognitionContext(input.head,command),'complete appearance recognition context',APPEARANCE_RECOGNITION_CONTEXT_BYTES),body={contractVersion:1,tenantId:input.tenantId,projectKey:input.projectKey,subjectId:input.subjectId,nativeTenantId:input.nativeTenantId,command,context,contextDigest:projectCommandDigest(context,APPEARANCE_RECOGNITION_CONTEXT_BYTES),recognitionState:'not_requested',nativeEffect:'not_requested',mediaEffect:'not_requested',adoptionProof:'not_loaded'};
  return captureAppearanceRecognitionSource({...body,digest:projectCommandDigest(body,1_048_064)});
}

/** Actual one-head source preparation. No model execution, task, budget reservation, source save or native write. */
export class AppearanceRecognitionSourceApplication{
  constructor(private readonly options:Pick<ProjectApplicationOptions,'tenantId'|'identities'|'reads'>){}
  async read(input:{subject:unknown;projectId:string;command:unknown}){
    const command=captureProjectCommand(AppearanceRecognitionQuerySchema,input.command,'appearance recognition source command',APPEARANCE_RECOGNITION_QUERY_BYTES),projectKey=captureProjectCommand(IntakeIdSchema,input.projectId,'appearance recognition project',1024),subject=parseIdentity(input.subject);authorize(subject,this.options.tenantId,projectKey,'project:read');
    const mapped=await this.options.identities.resolveProject({tenantId:this.options.tenantId,projectId:projectKey});if(mapped.tenantId!==this.options.tenantId||mapped.projectId!==projectKey)throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition source project mapping');
    if(mapped.versionKey.projectId!==command.expectedProjectId)throw new ProjectApplicationError('CONFLICT','appearance recognition native project');
    const stored=await this.options.reads.head(mapped.versionKey);if(!stored)throw new ProjectApplicationError('NOT_FOUND','appearance recognition native head');const {head,writeVersion}=stored;
    if(head.project.id!==mapped.versionKey.projectId||head.revision.status!=='adopted')throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition adopted source');if(head.package_id!==command.expectedPackageId)throw new ProjectApplicationError('CONFLICT','appearance recognition native package');
    if(head.revision.number!==command.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','appearance recognition original snapshot');if(writeVersion!==command.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','appearance recognition original write version');
    try{
      return createAppearanceRecognitionSource({head,command,tenantId:subject.tenantId,projectKey,subjectId:subject.userId,nativeTenantId:mapped.versionKey.tenantId});
    }catch(problem){if(problem instanceof AppearanceRecognitionError)throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'?'CONFLICT':problem.code==='INCOMPLETE'?'SOURCE_POLICY_MISSING':'INVALID_INPUT','appearance recognition source '+problem.context);throw problem;}
  }
}
