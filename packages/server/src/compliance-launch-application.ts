import {AccessError,authorize,parseIdentity,permissionsFor} from '@camery/access';
import {ComplianceError} from '@camery/compliance';
import {captureScanProgress} from '@camery/compliance/node';
import type {ComplianceHost,ScreenplaySelection} from '@camery/compliance/node';
import {ComplianceLaunchSourceQuerySchema,ComplianceLaunchSourceResultSchema,ComplianceLaunchCommandSchema,ComplianceLaunchReceiptSchema,ComplianceLaunchCapabilitiesSchema} from '@camery/ir/compliance-launch';
import type {ComplianceLaunchSource,ComplianceLaunchCommand} from '@camery/ir/compliance-launch';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import type {ComplianceLaunchOptions} from './compliance-launch-options.js';

interface Context {subject:unknown;projectId:string}
const hash=(value:unknown)=>projectCommandDigest(value,1048576,'compliance launch digest');
export function complianceLaunchPresetDigest(preset:{policy:unknown;execution:unknown}){return hash({policy:preset.policy,execution:preset.execution});}
function nativeSource(source:ComplianceLaunchSource,scope:{tenantId:string;projectId:string}):ScreenplaySelection {return {key:{...scope,candidateId:source.candidateId},variant:source.variant,expectedPreparationDigest:source.expectedPreparationDigest,expectedReviewDigest:source.expectedReviewDigest,finalization:source.finalization??null};}
function publicSource(source:ScreenplaySelection):ComplianceLaunchSource {return {candidateId:source.key.candidateId,variant:source.variant,expectedPreparationDigest:source.expectedPreparationDigest,expectedReviewDigest:source.expectedReviewDigest,...(source.finalization?{finalization:source.finalization}:{})};}

/** One explicit immutable advisory scan. The separate worker schedules its original batches. */
export class ComplianceLaunchApplication {
  constructor(private readonly tenantId:string,private readonly options?:ComplianceLaunchOptions){}
  private context(input:Context,writing=false,configurationRequired=true){const subject=parseIdentity(input.subject),projectId=captureProjectCommand(IntakeIdSchema,input.projectId,'compliance launch project',1024);authorize(subject,this.tenantId,projectId,writing?'candidate:write':'project:read');if(configurationRequired&&this.options&&projectId!==this.options.projectId)throw new AccessError('FORBIDDEN');const scope={tenantId:this.tenantId,projectId},host:ComplianceHost={actor:{kind:'human',id:subject.userId},scope,at:new Date().toISOString(),authorize:request=>(request.action==='compliance:read'||writing&&request.action==='compliance:scan')&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};return {subject,scope,host};}
  private configured(){if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','compliance launch unavailable');return this.options;}
  capabilities(input:Context){const context=this.context(input,false,false),options=this.options?.projectId===context.scope.projectId?this.options:undefined,preset=options?.presetFor(context.scope.projectId)??null;return ComplianceLaunchCapabilitiesSchema.parse({contractVersion:1,projectKey:context.scope.projectId,enabled:!!options,canStart:!!(options?.startsEnabled&&preset&&options.authorId===context.subject.userId&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:write')),authorId:options?.authorId??null,preset:preset?{digest:complianceLaunchPresetDigest(preset),label:preset.label,execution:preset.execution,policy:{id:preset.policy.id,revision:preset.policy.revision,label:preset.policy.label,authority:preset.policy.authority,categories:preset.policy.categories.length,rules:preset.policy.rules.length,digest:hash(preset.policy),json:JSON.stringify(preset.policy)}}:null});}
  async source(input:Context&{command:unknown}){
    const context=this.context(input),query=captureProjectCommand(ComplianceLaunchSourceQuerySchema,input.command,'compliance source query',32768),options=this.configured(),key={...context.scope,candidateId:query.candidateId};
    const sourceHost={actor:context.host.actor,scope:context.scope,at:context.host.at,authorize:(request:{action:string;scope:{tenantId:string;projectId:string}})=>request.action==='screenplay:read'&&request.scope.tenantId===context.scope.tenantId&&request.scope.projectId===context.scope.projectId};
    const progress=await options.scripts.read(key,sourceHost),p=progress.preparation;
    if(p.key.tenantId!==key.tenantId||p.key.projectId!==key.projectId||p.key.candidateId!==key.candidateId)throw new ProjectApplicationError('STORAGE_FAILED','compliance source scope');
    if(query.variant==='reviewed'&&!progress.review)throw new ProjectApplicationError('NOT_FOUND','compliance reviewed screenplay');
    if(query.variant==='candidate'&&progress.review!==null)throw new ProjectApplicationError('CONFLICT','compliance superseded candidate');
    return ComplianceLaunchSourceResultSchema.parse({contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,source:{candidateId:query.candidateId,variant:query.variant,expectedPreparationDigest:p.digest,expectedReviewDigest:query.variant==='reviewed'?progress.review!.digest:null},currentness:'not_checked',finalization:'not_requested',readOnly:true});
  }
  private async original(context:ReturnType<ComplianceLaunchApplication['context']>,command:ComplianceLaunchCommand){
    const key={...context.scope,runId:command.runId},progress=captureScanProgress(key,await this.configured().store.read(key,context.host)),run=progress.run;
    if(run.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    if(hash(publicSource(run.source.selection))!==hash(command.source)||complianceLaunchPresetDigest(run)!==command.expectedPresetDigest)throw new ProjectApplicationError('CONFLICT','compliance original launch command');
    return ComplianceLaunchReceiptSchema.parse({contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,runId:key.runId,runDigest:run.digest,commandDigest:hash(command),presetDigest:command.expectedPresetDigest,actorId:run.authorId,at:run.createdAt,source:{candidateId:run.source.selection.key.candidateId,variant:run.source.selection.variant,digest:run.source.digest},policy:{id:run.policy.id,revision:run.policy.revision,authority:run.policy.authority},batchCount:run.manifest.length,literalFindingCount:run.literal.findings.length,sourceStatus:'historical_precheck_run',dispatch:'not_requested',requiresHumanReview:true,mediaQualityVerified:false,legalClearance:false});
  }
  async record(input:Context&{command:unknown}){const context=this.context(input),command=captureProjectCommand(ComplianceLaunchCommandSchema,input.command,'compliance original command',32768);return this.original(context,command);}
  async start(input:Context&{command:unknown}){
    const context=this.context(input,true),command=captureProjectCommand(ComplianceLaunchCommandSchema,input.command,'compliance start command',32768),options=this.configured();
    try{return await this.original(context,command);}catch(error){if(!(error instanceof ComplianceError)||error.code!=='NOT_FOUND')throw error;}
    if(!options.startsEnabled||context.subject.userId!==options.authorId)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','compliance new starts disabled');
    const preset=options.presetFor(context.scope.projectId);if(!preset||complianceLaunchPresetDigest(preset)!==command.expectedPresetDigest)throw new ProjectApplicationError('CONFLICT','compliance deployment preset changed');
    await options.store.start({key:{...context.scope,runId:command.runId},source:nativeSource(command.source,context.scope),policy:preset.policy,execution:preset.execution},context.host);
    return this.original(context,command);
  }
}
