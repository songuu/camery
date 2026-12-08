import {AccessError,authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {Pin} from '@camery/methods';
import {createChunkPlan} from '@camery/bible';
import {executionForChunks} from '@camery/bible/node';
import type {BibleExecution} from '@camery/bible/node';
import type {SourceInput} from '@camery/bible';
import {outlineExecution,validateOutlineBrief} from '@camery/script/outline/node';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ADAPTATION_PRODUCTION_START_BYTES,AdaptationProductionStartCapabilitiesSchema,AdaptationProductionPreparationQuerySchema,AdaptationProductionPreparationSchema,AdaptationProductionStartCommandSchema,AdaptationProductionStartReceiptSchema} from '@camery/ir/adaptation-production-start';
import type {AdaptationProductionPreparationQuery,AdaptationProductionStartCommand} from '@camery/ir/adaptation-production-start';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {adaptationProductionDigest,adaptationProductionIdentity,captureAdaptationProductionIntent} from './adaptation-production-contracts.js';
import type {AdaptationProductionIntent} from './adaptation-production-contracts.js';
import type {AdaptationProductionStartOptions} from './adaptation-production-start-options.js';

interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'adaptation production start',ADAPTATION_PRODUCTION_START_BYTES),hash=(input:unknown)=>projectCommandDigest(input,ADAPTATION_PRODUCTION_START_BYTES);
const reservation=(execution:Pick<BibleExecution,'currency'|'reservation'|'limits'>,count:number)=>({currency:execution.currency,tokens:execution.reservation.tokens*count,costMicros:execution.reservation.costMicros*count,tokenLimit:execution.limits.tokens,costLimitMicros:execution.limits.costMicros});
/** Explicit intent creation. Original paid tasks and all human gates remain owned by their existing domain flows. */
export class AdaptationProductionStartApplication{
  constructor(private readonly tenantId:string,private readonly options?:AdaptationProductionStartOptions){if(options&&options.tenantId!==tenantId)throw new Error('Adaptation production start tenant mismatch');}
  private context(input:Context,mode:'read'|'write'|'capabilities'='read'){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,mode==='write'?'task:run':'project:read');
    if(mode!=='capabilities'&&this.options&&projectId!==this.options.projectId)throw new AccessError('FORBIDDEN');
    return {subject,scope:{tenantId:this.tenantId,projectId}};
  }
  private configured(){if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','adaptation production start unavailable');return this.options;}
  private presets(projectId:string){
    const bible=this.options?.biblePresetFor(projectId),outline=this.options?.outlinePresetFor(projectId);
    const biblePin=bible?{method:capture(Pin,bible.method),execution:executionForChunks(bible.execution,1)}:null;
    if(biblePin&&biblePin.method.id!=='story-bible-extract')throw new ProjectApplicationError('CONFLICT','adaptation production Bible method');
    const outlinePin=outline?outlineExecution(outline.execution):null;
    return {bible:biblePin?{...biblePin,digest:hash(biblePin),label:bible!.label}:null,outline:outlinePin?{execution:outlinePin,digest:hash(outlinePin),label:outline!.label}:null};
  }
  capabilities(input:Context){
    const context=this.context(input,'capabilities'),enabled=!!this.options&&this.options.projectId===context.scope.projectId,profiles=enabled?this.presets(context.scope.projectId):null;
    return capture(AdaptationProductionStartCapabilitiesSchema,{contractVersion:1,projectKey:context.scope.projectId,enabled,
      canStart:enabled&&this.options!.startsEnabled&&context.subject.userId===this.options!.authorId&&profiles?.bible!==null&&profiles?.outline!==null&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('task:run'),
      authorId:enabled?this.options!.authorId:null,biblePreset:profiles?.bible?{digest:profiles.bible.digest,label:profiles.bible.label}:null,outlinePreset:profiles?.outline?{digest:profiles.outline.digest,label:profiles.outline.label}:null});
  }
  private async prepare(context:ReturnType<AdaptationProductionStartApplication['context']>,query:AdaptationProductionPreparationQuery){
    const options=this.configured(),profiles=this.presets(context.scope.projectId);
    if(!profiles.bible||!profiles.outline)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','adaptation production model presets unavailable');
    const key={...context.scope,documentId:query.documentId};let source:SourceInput;
    if(query.kind==='novel'){
      const stored=await options.novels.read({...key,readerId:context.subject.userId});
      source={...key,kind:'novel',revision:stored.snapshot.revision,document:stored.document};
    }else{
      const stored=await options.scripts.read(key);
      if(stored.summary.documentId!==query.documentId||stored.summary.kind!=='script')throw new ProjectApplicationError('STORAGE_FAILED','adaptation production stored script identity');
      source={...key,kind:'script',revision:stored.summary.revision,document:stored.document};
    }
    // This rebuild consumes the entire imported document, never a UI page or only the affordable prefix.
    const plan=createChunkPlan(source,query.chunkLimits);
    if(plan.source.revision!==query.expectedRevision||plan.source.sourceDigest!==query.expectedSourceDigest)throw new ProjectApplicationError('CONFLICT','adaptation production source changed');
    executionForChunks(profiles.bible.execution,plan.chunks.length);
    const storedBrief=await options.outlines.getBrief({...context.scope,briefId:query.briefId}),brief=validateOutlineBrief(storedBrief.brief);
    if(brief.tenantId!==context.scope.tenantId||brief.projectId!==context.scope.projectId||brief.briefId!==query.briefId)throw new ProjectApplicationError('STORAGE_FAILED','adaptation production stored brief scope');
    if(brief.revision!==query.expectedBriefRevision||brief.digest!==query.expectedBriefDigest)throw new ProjectApplicationError('CONFLICT','adaptation production brief changed');
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,
      source:{documentId:query.documentId,kind:query.kind,revision:plan.source.revision,sourceDigest:plan.source.sourceDigest},outlineBrief:{briefId:brief.briefId,revision:brief.revision,digest:brief.digest},episodeCount:brief.episodeCount,
      totalCharacters:plan.source.totalCharacters,totalChunks:plan.chunks.length,planDigest:plan.digest,chunkLimits:query.chunkLimits,
      biblePresetDigest:profiles.bible.digest,outlinePresetDigest:profiles.outline.digest,bibleReservation:reservation(profiles.bible.execution,plan.chunks.length),outlineReservation:reservation(profiles.outline.execution,1),
      sourceStatus:'whole_source_preparation',observation:'snapshot_at_read',readOnly:true};
    return {preparation:capture(AdaptationProductionPreparationSchema,{...body,preparationDigest:hash(body)}),profiles};
  }
  async preparation(input:Context&{command:unknown}){const context=this.context(input),query=capture(AdaptationProductionPreparationQuerySchema,input.command);return (await this.prepare(context,query)).preparation;}
  private command(intent:AdaptationProductionIntent):AdaptationProductionStartCommand{
    if(intent.version!==2)throw new ProjectApplicationError('CONFLICT','adaptation production has no original public start command');
    return capture(AdaptationProductionStartCommandSchema,{productionId:intent.productionId,documentId:intent.source.documentId,kind:intent.source.kind,expectedRevision:intent.source.expectedRevision,expectedSourceDigest:intent.source.expectedSourceDigest,
      briefId:intent.outline.briefId,expectedBriefRevision:intent.outline.expectedRevision,expectedBriefDigest:intent.outline.expectedBriefDigest,chunkLimits:intent.bible.chunkLimits,
      expectedBiblePresetDigest:hash({method:intent.bible.method,execution:intent.bible.execution}),expectedOutlinePresetDigest:hash(intent.outline.execution),expectedPreparationDigest:intent.launch.expectedPreparationDigest});
  }
  private receipt(context:ReturnType<AdaptationProductionStartApplication['context']>,intent:AdaptationProductionIntent,command:AdaptationProductionStartCommand){
    if(intent.tenantId!==context.scope.tenantId||intent.projectId!==context.scope.projectId||intent.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    const original=this.command(intent);if(hash(original)!==hash(command))throw new ProjectApplicationError('CONFLICT','adaptation production immutable original command');
    const body={contractVersion:1,tenantId:intent.tenantId,projectKey:intent.projectId,authorId:intent.authorId,productionId:intent.productionId,intentDigest:adaptationProductionDigest(intent),commandDigest:hash(original),...adaptationProductionIdentity(intent),
      source:{documentId:original.documentId,kind:original.kind,revision:original.expectedRevision,sourceDigest:original.expectedSourceDigest},outlineBrief:{briefId:original.briefId,revision:original.expectedBriefRevision,digest:original.expectedBriefDigest},chunkLimits:original.chunkLimits,
      preparationDigest:original.expectedPreparationDigest,biblePresetDigest:original.expectedBiblePresetDigest,outlinePresetDigest:original.expectedOutlinePresetDigest,
      sourceStatus:'stored_production_intent',dispatch:'not_requested',humanReview:'not_loaded',nativeAdoption:'not_loaded',registeredAt:'not_recorded'};
    return capture(AdaptationProductionStartReceiptSchema,{...body,receiptDigest:hash(body)});
  }
  private async original(context:ReturnType<AdaptationProductionStartApplication['context']>,command:AdaptationProductionStartCommand){
    const stored=await this.configured().journal.read({...context.scope,productionId:command.productionId});
    return stored?this.receipt(context,captureAdaptationProductionIntent(stored),command):null;
  }
  async record(input:Context&{command:unknown}){const context=this.context(input),command=capture(AdaptationProductionStartCommandSchema,input.command),original=await this.original(context,command);if(!original)throw new ProjectApplicationError('NOT_FOUND','adaptation production original start');return original;}
  async start(input:Context&{command:unknown}){
    const context=this.context(input,'write'),command=capture(AdaptationProductionStartCommandSchema,input.command),options=this.configured();
    // Restore the original before current author, new-start flag, source, method or model configuration checks.
    const original=await this.original(context,command);if(original)return original;
    if(context.subject.userId!==options.authorId)throw new AccessError('FORBIDDEN');
    if(!options.startsEnabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','adaptation production new starts disabled');
    const {preparation,profiles}=await this.prepare(context,command);
    if(preparation.preparationDigest!==command.expectedPreparationDigest||preparation.biblePresetDigest!==command.expectedBiblePresetDigest||preparation.outlinePresetDigest!==command.expectedOutlinePresetDigest)throw new ProjectApplicationError('CONFLICT','adaptation production frozen preparation');
    const intent=captureAdaptationProductionIntent({version:2,...context.scope,productionId:command.productionId,authorId:context.subject.userId,
      source:{documentId:command.documentId,kind:command.kind,expectedRevision:command.expectedRevision,expectedSourceDigest:command.expectedSourceDigest},
      bible:{method:profiles.bible!.method,execution:profiles.bible!.execution,chunkLimits:command.chunkLimits},
      outline:{briefId:command.briefId,expectedRevision:command.expectedBriefRevision,expectedBriefDigest:command.expectedBriefDigest,execution:profiles.outline!.execution},launch:{expectedPreparationDigest:command.expectedPreparationDigest}});
    return this.receipt(context,captureAdaptationProductionIntent(await options.journal.put(intent)),command);
  }
}
