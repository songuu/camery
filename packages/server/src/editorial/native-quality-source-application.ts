import {authorize,parseIdentity} from '@camery/access';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {QualityNativeSourceQuerySchema,QualityNativeSourceResultSchema} from '@camery/ir/quality-launch';
import {ComplianceNativeSourceResultSchema} from '@camery/ir/compliance-launch';
import type {ScreenplayHost} from '@camery/script/screenplay/node';
import type {ProjectApplicationOptions} from '../projects/options.js';
import type {EditorialOptions} from './options.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

interface Context{subject:unknown;projectId:string}
/** Read the existing native audit and current handoff; JSON fields alone never grant adoption authority. */
export class EditorialNativeQualitySourceApplication{
  constructor(private readonly tenantId:string,private readonly options?:EditorialOptions,private readonly identities?:Pick<ProjectApplicationOptions['identities'],'resolveProject'>){}
  private context(input:Context){
    const subject=parseIdentity(input.subject),projectId=captureProjectCommand(IntakeIdSchema,input.projectId,'quality native source project',1024);authorize(subject,this.tenantId,projectId,'project:read');const scope={tenantId:this.tenantId,projectId};
    const host:ScreenplayHost={actor:{kind:'human',id:subject.userId},scope,at:this.options?.now?.()??new Date().toISOString(),authorize:request=>request.action==='screenplay:read'&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};
    return {subject,scope,host};
  }
  capabilities(input:Context){const context=this.context(input);return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled:!!this.identities&&!!this.options?.screenplayProofs,readOnly:true as const};}
  async complianceSource(input:Context&{command:unknown}){
    const actual=await this.source(input);if(actual.source.kind!=='screenplay')throw new ProjectApplicationError('STORAGE_FAILED','native precheck writing source');
    const {kind:_kind,...source}=actual.source;
    return captureProjectCommand(ComplianceNativeSourceResultSchema,{...actual,source},'compliance native source response',32768);
  }
  async source(input:Context&{command:unknown}){
    const context=this.context(input),query=captureProjectCommand(QualityNativeSourceQuerySchema,input.command,'quality native source request',32768),proofs=this.options?.screenplayProofs;
    if(!proofs||!this.identities)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality native source unavailable');
    const mapped=await this.identities.resolveProject(context.scope);if(mapped.tenantId!==context.scope.tenantId||mapped.projectId!==context.scope.projectId)throw new ProjectApplicationError('STORAGE_FAILED','quality native source mapping');
    const target=mapped.versionKey;if(target.projectId!==query.nativeProjectId)throw new ProjectApplicationError('CONFLICT','quality native source selected project');
    const selection={scope:context.scope,target,changeId:query.scriptChangeId},proof=await proofs.adoptionProof(selection,context.host),p=proof.progress.preparation,review=proof.progress.review,receipt=proof.receipt,key=proof.binding.key;
    if(key.tenantId!==context.scope.tenantId||key.projectId!==context.scope.projectId||p.key.tenantId!==key.tenantId||p.key.projectId!==key.projectId||p.key.candidateId!==key.candidateId||receipt.key.tenantId!==key.tenantId||receipt.key.projectId!==key.projectId||receipt.key.candidateId!==key.candidateId||receipt.target.tenantId!==target.tenantId||receipt.target.projectId!==target.projectId||receipt.changeId!==query.scriptChangeId||receipt.scope.id!==query.episodeId||p.context.episode.id!==query.episodeId||receipt.digest!==query.expectedScriptDigest||!review||review.digest!==receipt.reviewDigest||proof.head.project.id!==target.projectId||proof.head.package_id!==p.context.packageId)throw new ProjectApplicationError('CONFLICT','quality native source original proof');
    const handoff=await proofs.handoff(selection,context.host);if(handoff.script.digest!==receipt.digest||handoff.script.changeId!==receipt.changeId||handoff.script.scope.id!==query.episodeId)throw new ProjectApplicationError('CONFLICT','quality native source handoff changed');
    // The old candidate remains the writing identity; changeId is the distinct native adoption address.
    return captureProjectCommand(QualityNativeSourceResultSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,nativeProjectId:target.projectId,packageId:proof.head.package_id,episodeId:query.episodeId,scriptChangeId:receipt.changeId,scriptDigest:receipt.digest,adoptedRevision:receipt.toRevision,source:{kind:'screenplay',candidateId:key.candidateId,variant:'reviewed',expectedPreparationDigest:p.digest,expectedReviewDigest:review.digest,finalization:{target,changeId:receipt.changeId,expectedReceiptDigest:receipt.digest}},handoffState:handoff.state,currentness:'handoff_replayed_at_read',sourceStatus:'native_screenplay_adoption',readOnly:true},'quality native source response',32768);
  }
}
