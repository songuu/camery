import {AccessError,authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {ScreenplayError} from '@camery/script/screenplay';
import {ScreenplayRulesSchema} from '@camery/script/screenplay/contracts';
import {captureScreenplayGenerationProgress,validateScreenplayGenerationRun,screenplayExecution,enqueueScreenplayTask} from '@camery/script/screenplay/node';
import type {ScreenplayGenerationRun,ScreenplayHost,ScreenplayGenerationDispatch} from '@camery/script/screenplay/node';
import {ScreenplayLaunchCommandSchema,ScreenplayLaunchReceiptSchema} from '@camery/ir/screenplay-launch';
import type {ScreenplayLaunchCommand} from '@camery/ir/screenplay-launch';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import type {ProjectApplicationOptions} from './projects/options.js';
import type {ScreenplayLaunchOptions} from './screenplay-launch-options.js';
import {ScreenplayPrepareApplication} from './editorial/screenplay-prepare-application.js';
import {ScreenplayRunCatalogQuerySchema,ScreenplayRunCatalogPageSchema} from '@camery/ir/screenplay-run-catalog';
import {encodeReadCursor,decodeReadCursor} from './projects/read-cursor.js';
import {ScreenplayRunPageSchema} from './screenplay-catalog.js';

interface Context{subject:unknown;projectId:string}
type Identities=Pick<ProjectApplicationOptions['identities'],'resolveProject'>;
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'screenplay launch request',32768),hash=(input:unknown)=>projectCommandDigest(input,32768,'screenplay launch command');
export class ScreenplayLaunchApplication{
  private readonly sourceReader:ScreenplayPrepareApplication;
  constructor(private readonly tenantId:string,private readonly options?:ScreenplayLaunchOptions,private readonly identities?:Identities){if(options&&options.tenantId!==tenantId)throw new Error('Screenplay launch tenant mismatch');this.sourceReader=new ScreenplayPrepareApplication(tenantId,options?{tenantId,screenplay:options.source}:undefined,identities);}
  private context(input:Context,writing=false){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,writing?'candidate:write':'project:read');if(this.options&&projectId!==this.options.projectId)throw new AccessError('FORBIDDEN');
    const scope={tenantId:this.tenantId,projectId},host:ScreenplayHost={actor:{kind:'human',id:subject.userId},scope,at:new Date().toISOString(),authorize:request=>(request.action==='screenplay:read'||writing&&request.action==='screenplay:prepare')&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};return {subject,scope,host};
  }
  private configured(){if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay launch unavailable');return this.options;}
  private preset(projectId:string){const original=this.configured().presetFor(projectId);if(original===null)return null;const value=capture(z.strictObject({execution:z.unknown(),label:z.string().min(1)}),original),execution=screenplayExecution(value.execution);return {execution,label:value.label,digest:hash(execution)};}
  capabilities(input:Context){const context=this.context(input),enabled=!!(this.options&&this.identities),preset=enabled?this.preset(context.scope.projectId):null;return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled,canStart:enabled&&this.options!.startsEnabled&&preset!==null&&context.subject.userId===this.options!.authorId&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:write'),authorId:this.options?.authorId??null,preset};}
  source(input:Context&{command:unknown}){this.context(input);this.configured();return this.sourceReader.source(input);}
  async catalog(input:Context&{command:unknown}){
    const context=this.context(input),query=capture(ScreenplayRunCatalogQuerySchema,input.command),catalog=this.configured().catalog;if(!catalog)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay run catalog unavailable');
    const binding={kind:'screenplay-owner-run-catalog',...context.scope,userId:context.subject.userId,sessionId:context.subject.sessionId},cursor=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({cursor:z.string().min(1).max(4096)})).cursor:undefined;
    const page=captureProjectCommand(ScreenplayRunPageSchema,await catalog.list({...context.scope,authorId:context.subject.userId,...(cursor?{cursor}:{})}),'screenplay owner run catalog',32768);
    return captureProjectCommand(ScreenplayRunCatalogPageSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,items:page.items,nextCursor:page.nextCursor?encodeReadCursor(binding,{cursor:page.nextCursor}):null,sourceStatus:'discovery_metadata',readOnly:true},'screenplay owner run catalog response',983040);
  }
  value(input:Context&{command:unknown}){this.context(input);this.configured();return this.sourceReader.value(input);}
  private match(context:ReturnType<ScreenplayLaunchApplication['context']>,command:ScreenplayLaunchCommand,run:ScreenplayGenerationRun){
    if(run.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    const actual={nativeProjectId:run.source.native.target.projectId,episodeId:run.context.episode.id,expectedSnapshotRevision:run.source.native.snapshotRevision,rules:run.context.rules,runId:run.runId,candidateId:run.candidateId,expectedPackageDigest:run.source.native.packageDigest,expectedContextDigest:run.source.contextDigest,expectedPresetDigest:hash(run.execution),notes:run.notes};
    if(run.expectedContextDigest!==command.expectedContextDigest||hash(actual)!==hash(command))throw new ProjectApplicationError('CONFLICT','screenplay original launch command');return run;
  }
  private async original(context:ReturnType<ScreenplayLaunchApplication['context']>,command:ScreenplayLaunchCommand){const key={...context.scope,runId:command.runId},progress=captureScreenplayGenerationProgress(key,await this.configured().store.read(key,context.host));return this.match(context,command,progress.run);}
  private receipt(context:ReturnType<ScreenplayLaunchApplication['context']>,command:ScreenplayLaunchCommand,run:ScreenplayGenerationRun,dispatch?:ScreenplayGenerationDispatch){
    return captureProjectCommand(ScreenplayLaunchReceiptSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,runId:run.runId,candidateId:run.candidateId,runDigest:run.digest,contextDigest:run.source.contextDigest,presetDigest:hash(run.execution),commandDigest:hash(command),nativeProjectId:run.source.native.target.projectId,episodeId:run.context.episode.id,sourceSnapshotRevision:run.source.native.snapshotRevision,sourcePackageDigest:run.source.native.packageDigest,actorId:run.authorId,at:run.createdAt,sourceStatus:'historical_generation_run',dispatch:dispatch?.state??'not_requested',task:dispatch?.state==='task'?{taskId:dispatch.task.taskId,status:dispatch.task.status}:null,humanReview:'not_loaded',nativeAdoptionProof:'not_loaded',handoffProof:'not_loaded'},'screenplay launch acknowledgement',983040);
  }
  async start(input:Context&{command:unknown}){
    const command=capture(ScreenplayLaunchCommandSchema,input.command),context=this.context(input,true),options=this.configured();if(context.subject.userId!==options.authorId)throw new AccessError('FORBIDDEN');if(!options.startsEnabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay starts disabled');
    let run:ScreenplayGenerationRun|null=null;try{run=await this.original(context,command);}catch(error){if(!(error instanceof ScreenplayError)||error.code!=='NOT_FOUND')throw error;}
    if(run===null){
      if(!this.identities)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay project mapping unavailable');const binding=await this.identities.resolveProject(context.scope);
      if(binding.tenantId!==context.scope.tenantId||binding.projectId!==context.scope.projectId)throw new ProjectApplicationError('STORAGE_FAILED','screenplay launch business binding');if(binding.versionKey.projectId!==command.nativeProjectId)throw new ProjectApplicationError('CONFLICT','screenplay launch native project');
      const preset=this.preset(context.scope.projectId);if(!preset)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay text model unavailable');if(preset.digest!==command.expectedPresetDigest)throw new ProjectApplicationError('CONFLICT','screenplay launch preset changed');
      const key={...context.scope,runId:command.runId},stored=await options.store.start({key,candidateId:command.candidateId,target:binding.versionKey,episodeId:command.episodeId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedPackageDigest:command.expectedPackageDigest,expectedContextDigest:command.expectedContextDigest,rules:capture(ScreenplayRulesSchema,command.rules),notes:command.notes,execution:preset.execution},context.host);
      run=this.match(context,command,validateScreenplayGenerationRun(key,stored));
    }
    // The original dispatch preserves an existing paid/unknown task before consulting current source. No new task identity is minted here.
    const dispatch=await enqueueScreenplayTask(options.store,options.tasks,{...context.scope,runId:command.runId},context.host);return this.receipt(context,command,run,dispatch);
  }
  async record(input:Context&{command:unknown}){const command=capture(ScreenplayLaunchCommandSchema,input.command),context=this.context(input);return this.receipt(context,command,await this.original(context,command));}
}
