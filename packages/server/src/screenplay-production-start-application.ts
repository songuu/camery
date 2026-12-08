import {AccessError,authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ScreenplayProductionStartCapabilitiesSchema,ScreenplayProductionSourceQuerySchema,ScreenplayProductionSourceSchema,ScreenplayProductionStartCommandSchema,ScreenplayProductionStartReceiptSchema} from '@camery/ir/screenplay-production-start';
import type {ScreenplayProductionSourceQuery,ScreenplayProductionStartCommand} from '@camery/ir/screenplay-production-start';
import {ScreenplayRulesSchema} from '@camery/script/screenplay/contracts';
import {screenplayExecution} from '@camery/script/screenplay/node';
import type {ScreenplayHost} from '@camery/script/screenplay/node';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import type {ProjectApplicationOptions} from './projects/options.js';
import type {ScreenplayLaunchOptions} from './screenplay-launch-options.js';
import {captureScreenplayProductionIntent,screenplayProductionDigest} from './screenplay-production-contracts.js';
import type {ScreenplayProductionIntent} from './screenplay-production-contracts.js';
import {projectScreenplayProductionEpisodes} from './screenplay-production-source.js';
import {readScreenplayProductionLineage} from './screenplay-production-lineage.js';
import type {AdaptationProductionReadOptions} from './adaptation-production-read-options.js';

interface Context{subject:unknown;projectId:string}
type Identities=Pick<ProjectApplicationOptions['identities'],'resolveProject'>;
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'screenplay production start',32768),hash=(input:unknown)=>projectCommandDigest(input,32768);
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
/** Stores explicit intent only; original per-episode workers own all actual tasks and model calls. */
export class ScreenplayProductionStartApplication{
  constructor(private readonly tenantId:string,private readonly options?:ScreenplayLaunchOptions,private readonly identities?:Identities,private readonly upstream?:AdaptationProductionReadOptions){if(options&&options.tenantId!==tenantId||upstream&&upstream.tenantId!==tenantId)throw new Error('Screenplay production start tenant mismatch');}
  private context(input:Context,mode:'read'|'write'|'capabilities'='read'){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,mode==='write'?'candidate:write':'project:read');if(mode!=='capabilities'&&this.options&&projectId!==this.options.projectId)throw new AccessError('FORBIDDEN');
    const scope={tenantId:this.tenantId,projectId},host:ScreenplayHost={actor:{kind:'human',id:subject.userId},scope,at:new Date().toISOString(),authorize:request=>request.action==='screenplay:read'&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};return {subject,scope,host};
  }
  private configured(){if(!this.options?.productionLaunch||!this.identities)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay production start unavailable');return {options:this.options,launch:this.options.productionLaunch,identities:this.identities};}
  private preset(projectId:string){
    const original=this.options?.presetFor(projectId);if(!original)return null;const value=capture(z.strictObject({execution:z.unknown(),label:z.string().min(1)}),original),execution=screenplayExecution(value.execution);return {execution,label:value.label,digest:hash(execution)};
  }
  capabilities(input:Context){
    const context=this.context(input,'capabilities'),enabled=!!(this.options?.productionLaunch&&this.identities&&context.scope.projectId===this.options.projectId),preset=enabled?this.preset(context.scope.projectId):null;
    return capture(ScreenplayProductionStartCapabilitiesSchema,{contractVersion:1,projectKey:context.scope.projectId,enabled,canStart:enabled&&this.options!.productionLaunch!.startsEnabled&&preset!==null&&context.subject.userId===this.options!.authorId&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:write'),authorId:enabled?this.options!.authorId:null,preset,...(enabled&&this.upstream?.projectId===context.scope.projectId?{upstreamEnabled:true}:{})});
  }
  private async sourceView(context:ReturnType<ScreenplayProductionStartApplication['context']>,query:ScreenplayProductionSourceQuery){
    const {options,identities}=this.configured(),mapped=await identities.resolveProject(context.scope);
    if(mapped.tenantId!==context.scope.tenantId||mapped.projectId!==context.scope.projectId)throw new ProjectApplicationError('STORAGE_FAILED','screenplay production business mapping');
    if(mapped.versionKey.projectId!==query.nativeProjectId)throw new ProjectApplicationError('CONFLICT','screenplay production native target');
    const rules=capture(ScreenplayRulesSchema,query.rules),view=await options.source.describeSource({scope:context.scope,target:mapped.versionKey,episodeId:query.episodeId,rules},context.host);
    if(!same(view.source.native.target,mapped.versionKey)||view.source.native.snapshotRevision!==query.expectedSnapshotRevision)throw new ProjectApplicationError('CONFLICT','screenplay production source revision');
    const plannedEpisodes=projectScreenplayProductionEpisodes(view,query.episodeCount);
    const upstream=query.upstream?await readScreenplayProductionLineage({tenantId:context.scope.tenantId,projectId:context.scope.projectId,authorId:context.subject.userId,query:query.upstream,view,...(this.upstream?{upstream:this.upstream}:{})}):null;
    return {view,plannedEpisodes,target:mapped.versionKey,rules,upstream};
  }
  async source(input:Context&{command:unknown}){
    const context=this.context(input),query=capture(ScreenplayProductionSourceQuerySchema,input.command),source=await this.sourceView(context,query),preset=this.preset(context.scope.projectId);if(!preset)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay production model preset');
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,nativeProjectId:source.target.projectId,packageId:source.view.context.packageId,snapshotRevision:source.view.source.native.snapshotRevision,packageDigest:source.view.source.native.packageDigest,contextDigest:source.view.source.contextDigest,rulesDigest:hash(source.rules),presetDigest:preset.digest,outline:{plan:source.view.context.outline.plan,sourceDigest:source.view.context.outline.sourceDigest},plannedEpisodes:source.plannedEpisodes,sourceStatus:'current_production_source',...(source.upstream?{upstream:source.upstream}:{})};
    return captureProjectCommand(ScreenplayProductionSourceSchema,{...body,sourceDigest:projectCommandDigest(body,65536)},'screenplay production source response',65536);
  }
  private command(intent:ScreenplayProductionIntent):ScreenplayProductionStartCommand{
    if(intent.version===1)throw new ProjectApplicationError('CONFLICT','screenplay production has no original public start command');
    return capture(ScreenplayProductionStartCommandSchema,{productionId:intent.productionId,nativeProjectId:intent.target.projectId,episodeId:intent.episodes[0]!.id,episodeCount:intent.episodes.length,rules:intent.rules,notes:intent.notes,...intent.launch,...(intent.version===3?{upstream:{productionId:intent.upstream.productionId,expectedIntentDigest:intent.upstream.intentDigest}}:{})});
  }
  private receipt(context:ReturnType<ScreenplayProductionStartApplication['context']>,intent:ScreenplayProductionIntent,command:ScreenplayProductionStartCommand){
    if(intent.tenantId!==context.scope.tenantId||intent.projectId!==context.scope.projectId||intent.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    const original=this.command(intent);
    if(hash(original)!==hash(command))throw new ProjectApplicationError('CONFLICT','screenplay production immutable original command');
    return captureProjectCommand(ScreenplayProductionStartReceiptSchema,{contractVersion:1,tenantId:intent.tenantId,projectKey:intent.projectId,productionId:intent.productionId,authorId:intent.authorId,intentDigest:screenplayProductionDigest(intent),commandDigest:hash(original),nativeProjectId:intent.target.projectId,packageId:intent.packageId,firstEpisodeId:intent.episodes[0]!.id,totalEpisodes:intent.episodes.length,outline:intent.outline,sourceSnapshotRevision:original.expectedSnapshotRevision,sourcePackageDigest:original.expectedPackageDigest,contextDigest:original.expectedContextDigest,presetDigest:original.expectedPresetDigest,sourceStatus:'stored_production_intent',dispatch:'not_requested',humanReview:'not_loaded',nativeAdoptionProof:'not_loaded',handoffProof:'not_loaded',registeredAt:'not_recorded',...(intent.version===3?{upstream:intent.upstream}:{})},'stored screenplay production receipt',32768);
  }
  private async original(context:ReturnType<ScreenplayProductionStartApplication['context']>,command:ScreenplayProductionStartCommand){
    const {launch}=this.configured(),stored=await launch.journal.read({...context.scope,productionId:command.productionId});if(!stored)return null;
    return this.receipt(context,captureScreenplayProductionIntent(stored),command);
  }
  async record(input:Context&{command:unknown}){
    const context=this.context(input),command=capture(ScreenplayProductionStartCommandSchema,input.command),receipt=await this.original(context,command);if(!receipt)throw new ProjectApplicationError('NOT_FOUND','screenplay production original start');return receipt;
  }
  async start(input:Context&{command:unknown}){
    const context=this.context(input,'write'),command=capture(ScreenplayProductionStartCommandSchema,input.command),{options,launch}=this.configured();
    // Restore the real frozen command before new deployment author, start flags, profile or source checks.
    const original=await this.original(context,command);if(original)return original;
    if(context.subject.userId!==options.authorId)throw new AccessError('FORBIDDEN');if(!launch.startsEnabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay production starts disabled');
    const preset=this.preset(context.scope.projectId);if(!preset||preset.digest!==command.expectedPresetDigest)throw new ProjectApplicationError('CONFLICT','screenplay production preset changed');
    const source=await this.sourceView(context,command);if(source.view.source.native.packageDigest!==command.expectedPackageDigest||source.view.source.contextDigest!==command.expectedContextDigest)throw new ProjectApplicationError('CONFLICT','screenplay production frozen source');
    const intent=captureScreenplayProductionIntent({version:source.upstream?3:2,...context.scope,productionId:command.productionId,authorId:context.subject.userId,target:source.target,packageId:source.view.context.packageId,outline:{plan:source.view.context.outline.plan,sourceDigest:source.view.context.outline.sourceDigest},episodes:source.plannedEpisodes,rules:source.rules,notes:command.notes,execution:preset.execution,launch:{expectedSnapshotRevision:command.expectedSnapshotRevision,expectedPackageDigest:command.expectedPackageDigest,expectedContextDigest:command.expectedContextDigest,expectedPresetDigest:command.expectedPresetDigest},...(source.upstream?{upstream:source.upstream}:{})});
    return this.receipt(context,captureScreenplayProductionIntent(await launch.journal.put(intent)),command);
  }
}
