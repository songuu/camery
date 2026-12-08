import {AccessError,authorize,parseIdentity,permissionsFor} from '@camery/access';
import {QualityError} from '@camery/script/quality';
import {captureQualityProgress} from '@camery/script/quality/node';
import type {QualitySourceSelection,QualityHost} from '@camery/script/quality/node';
import {captureOutlineProgress} from '@camery/script/outline/node';
import {QualityLaunchSourceQuerySchema,QualityLaunchSourceSchema,QualityLaunchSourceResultSchema,QualityLaunchCapabilitiesSchema,QualityLaunchCommandSchema,QualityLaunchReceiptSchema} from '@camery/ir/quality-launch';
import type {QualityLaunchSource,QualityLaunchCommand} from '@camery/ir/quality-launch';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import type {QualityLaunchOptions} from './quality-launch-options.js';

interface Context {subject:unknown;projectId:string}
export {nativeSource as qualityLaunchNativeSource};
const hash=(value:unknown)=>projectCommandDigest(value,1048576,'quality launch digest');
export function qualityLaunchPresetDigest(value:{policy:unknown;executions:unknown}){return hash({policy:value.policy,executions:value.executions});}
function nativeSource(source:QualityLaunchSource,scope:{tenantId:string;projectId:string}):QualitySourceSelection{return source.kind==='outline'?{kind:'outline',key:{...scope,runId:source.runId},variant:source.variant,expectedRunDigest:source.expectedRunDigest,expectedCandidateDigest:source.expectedCandidateDigest,expectedReviewDigest:source.expectedReviewDigest}:{kind:'screenplay',key:{...scope,candidateId:source.candidateId},variant:source.variant,expectedPreparationDigest:source.expectedPreparationDigest,expectedReviewDigest:source.expectedReviewDigest,finalization:source.finalization??null};}
function publicSource(source:QualitySourceSelection):QualityLaunchSource {return source.kind==='outline'?{kind:'outline',runId:source.key.runId,variant:source.variant,expectedRunDigest:source.expectedRunDigest,expectedCandidateDigest:source.expectedCandidateDigest,expectedReviewDigest:source.expectedReviewDigest}:{kind:'screenplay',candidateId:source.key.candidateId,variant:source.variant,expectedPreparationDigest:source.expectedPreparationDigest,expectedReviewDigest:source.expectedReviewDigest,...(source.finalization?{finalization:source.finalization}:{})};}

/** Explicit creation of one original quality run. Batch scheduling belongs to the separate worker. */
export class QualityLaunchApplication {
  constructor(private readonly tenantId:string,private readonly options?:QualityLaunchOptions){}
  protected context(input:Context,writing=false,configurationRequired=true,action:'quality:run'|'quality:revise'='quality:run'){const subject=parseIdentity(input.subject),projectId=captureProjectCommand(IntakeIdSchema,input.projectId,'quality launch project',1024);authorize(subject,this.tenantId,projectId,writing?'candidate:write':'project:read');if(configurationRequired&&this.options&&projectId!==this.options.projectId)throw new AccessError('FORBIDDEN');const scope={tenantId:this.tenantId,projectId},host:QualityHost={actor:{kind:'human',id:subject.userId},scope,at:new Date().toISOString(),authorize:request=>(['quality:read','outline:read','screenplay:read'].includes(request.action)||writing&&request.action===action)&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};return {subject,scope,host};}
  protected configured(){if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality launch unavailable');return this.options;}
  capabilities(input:Context){const context=this.context(input,false,false),options=this.options?.projectId===context.scope.projectId?this.options:undefined,preset=options?.presetFor(context.scope.projectId)??null;return QualityLaunchCapabilitiesSchema.parse({contractVersion:1,projectKey:context.scope.projectId,enabled:!!options,canStart:!!(options?.startsEnabled&&preset&&options.authorId===context.subject.userId&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:write')),authorId:options?.authorId??null,preset:preset?{digest:qualityLaunchPresetDigest(preset),policy:{id:preset.policy.id,revision:preset.policy.revision,label:preset.policy.label,guidanceStatus:preset.policy.guidanceStatus,configuration:{digest:hash(preset.policy),json:JSON.stringify(preset.policy)}},reviewers:(['story','continuity','production'] as const).map(phase=>({phase,label:preset.labels[phase],modelIdentity:preset.executions[phase].modelIdentity,currency:preset.executions[phase].currency,reservation:preset.executions[phase].reservation,limits:preset.executions[phase].limits}))}:null});}
  async source(input:Context&{command:unknown}){
    const context=this.context(input),query=captureProjectCommand(QualityLaunchSourceQuerySchema,input.command,'quality launch source request',32768),options=this.configured();let source:QualityLaunchSource;
    if(query.kind==='outline'){
      const key={...context.scope,runId:query.objectId},progress=captureOutlineProgress(key,await options.outline.read(key));
      if(!progress.candidate)throw new ProjectApplicationError('NOT_FOUND','quality outline candidate');
      if(query.variant==='reviewed'&&progress.review?.status!=='reviewed')throw new ProjectApplicationError('NOT_FOUND','quality reviewed outline');
      if(query.variant==='candidate'&&progress.review!==null)throw new ProjectApplicationError('CONFLICT','quality superseded outline candidate');
      source={kind:'outline',runId:key.runId,variant:query.variant,expectedRunDigest:progress.run.digest,expectedCandidateDigest:progress.candidate.digest,expectedReviewDigest:query.variant==='reviewed'?progress.review!.digest:null};
    }else{
      const key={...context.scope,candidateId:query.objectId},progress=await options.scripts.read(key,context.host),p=progress.preparation;
      if(p.key.tenantId!==key.tenantId||p.key.projectId!==key.projectId||p.key.candidateId!==key.candidateId)throw new ProjectApplicationError('STORAGE_FAILED','quality screenplay source scope');
      if(query.variant==='reviewed'&&!progress.review)throw new ProjectApplicationError('NOT_FOUND','quality reviewed screenplay');
      if(query.variant==='candidate'&&progress.review!==null)throw new ProjectApplicationError('CONFLICT','quality superseded screenplay candidate');
      source={kind:'screenplay',candidateId:key.candidateId,variant:query.variant,expectedPreparationDigest:p.digest,expectedReviewDigest:query.variant==='reviewed'?progress.review!.digest:null};
    }
    return QualityLaunchSourceResultSchema.parse({contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,source:QualityLaunchSourceSchema.parse(source),currentness:'not_checked',finalization:'not_requested',readOnly:true});
  }
  private async original(context:ReturnType<QualityLaunchApplication['context']>,command:QualityLaunchCommand){
    const key={...context.scope,runId:command.runId},progress=captureQualityProgress(key,await this.configured().store.read(key,context.host)),run=progress.run;
    if(run.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    const executions=Object.fromEntries((['story','continuity','production'] as const).map(phase=>[phase,run.reviewers[phase].execution]));
    if(hash(publicSource(run.sourceSelection))!==hash(command.source)||qualityLaunchPresetDigest({policy:run.policy,executions})!==command.expectedPresetDigest)throw new ProjectApplicationError('CONFLICT','quality original launch command');
    return QualityLaunchReceiptSchema.parse({contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,runId:run.key.runId,runDigest:run.digest,commandDigest:hash(command),presetDigest:command.expectedPresetDigest,actorId:run.authorId,at:run.createdAt,initialStatus:run.initialState.projection.status,source:{kind:run.sourceSelection.kind,objectId:progress.cycles[0]!.source.objectId,variant:run.sourceSelection.variant,digest:run.initialSourceDigest},sourceStatus:'historical_quality_run',dispatch:'not_requested',requiresHumanReview:true,mediaQualityVerified:false,legalClearance:false});
  }
  async record(input:Context&{command:unknown}){const context=this.context(input),command=captureProjectCommand(QualityLaunchCommandSchema,input.command,'quality original run query',32768);return this.original(context,command);}
  async start(input:Context&{command:unknown}){
    const context=this.context(input,true),command=captureProjectCommand(QualityLaunchCommandSchema,input.command,'quality start command',32768),options=this.configured();
    try{return await this.original(context,command);}catch(error){if(!(error instanceof QualityError)||error.code!=='NOT_FOUND')throw error;}
    if(!options.startsEnabled||context.subject.userId!==options.authorId)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality new starts disabled');
    const preset=options.presetFor(context.scope.projectId);if(!preset||qualityLaunchPresetDigest(preset)!==command.expectedPresetDigest)throw new ProjectApplicationError('CONFLICT','quality deployment preset changed');
    await options.store.start({key:{...context.scope,runId:command.runId},source:nativeSource(command.source,context.scope),policy:preset.policy,executions:preset.executions},context.host);
    return this.original(context,command);
  }
}
