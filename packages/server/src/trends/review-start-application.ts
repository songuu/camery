import {AccessError,authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewSourceSchema} from '@camery/ir/trend-review';
import {TREND_REVIEW_SOURCE_BYTES,TrendReviewSourcesQuerySchema,TrendReviewSourcesSchema,TrendReviewSourceTextQuerySchema,TrendReviewSourceTextSchema,TrendReviewConfigurationsQuerySchema,TrendReviewConfigurationsSchema} from '@camery/ir/trend-review-sources';
import {TREND_REVIEW_START_BYTES,TrendReviewStartCapabilitiesSchema,TrendReviewPreparationQuerySchema,TrendReviewStartCommandSchema,type TrendReviewPreparationQuery,type TrendReviewStartCommand} from '@camery/ir/trend-review-start';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureTrendReviewRegistration,TrendReviewRegistryCatalogSchema,type TrendReviewRegistration} from './review-task-registry.js';
import {TREND_REVIEW_SELECTION_BYTES,TrendReviewCatalogQuerySchema,TrendReviewCatalogPageSchema,TrendReviewSelectionQuerySchema,TrendReviewSelectionSchema} from '@camery/ir/trend-review-catalog';
import {TrendReviewRunReceiptSchema} from '@camery/ir/trend-review-task';
import {captureTrendReviewPreset,captureTrendReviewPreparation,trendReviewStartDigest} from './review-start-data.js';
import type {TrendReviewStartOptions} from './review-start-options.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {readRegisteredTrendReviewProgress,loadRegisteredTrendReviewJournal} from './review-progress.js';
import {projectTrendReviewQuestions} from './review-questions.js';
import {TREND_REVIEW_QUESTIONS_BYTES,TREND_REVIEW_QUESTIONS_SNAPSHOT_BYTES,TrendReviewQuestionsQuerySchema,TrendReviewQuestionsPageSchema} from '@camery/ir/trend-review-questions';
import {registeredTrendReviewReceipt} from './review-start-receipt.js';
import {TrendReviewAnswerPreparationSchema,TREND_REVIEW_ANSWER_PREPARATION_BYTES} from '@camery/ir/trend-review-answer';
import {TREND_REVIEW_INBOX_BYTES,TrendReviewInboxQuerySchema,TrendReviewInboxPageSchema} from '@camery/ir/trend-review-inbox';

interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'trend review start',TREND_REVIEW_START_BYTES);
/** Saves only the original intent. Dispatch, actual charges and human decisions remain separate original flows. */
export class TrendReviewStartApplication{
  constructor(private readonly tenantId:string,private readonly options?:TrendReviewStartOptions){if(options&&options.tenantId!==tenantId)throw new Error('Trend review start tenant mismatch');}
  private context(input:Context,mode:'read'|'write'|'capabilities'='read'){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,mode==='write'?'task:run':'project:read');
    if(mode!=='capabilities'&&this.options&&this.options.projectId!==projectId)throw new AccessError('FORBIDDEN');return {subject,scope:{tenantId:this.tenantId,projectId,subjectId:subject.userId}};
  }
  private configured(){if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review start unavailable');return this.options;}
  private preset(projectId:string,role:TrendReviewPreparationQuery['role']){
    const input=this.options?.presetFor?.(projectId,role);if(!input)return null;const value=captureTrendReviewPreset(input);
    if(value.role!==role)throw new ProjectApplicationError('CONFLICT','trend review preset role');return value;
  }
  capabilities(input:Context){
    const context=this.context(input,'capabilities'),enabled=!!this.options&&this.options.projectId===context.scope.projectId,presets=enabled?(['development','screening'] as const).flatMap(role=>{const preset=this.preset(context.scope.projectId,role);return preset?[preset]:[];}):[];
    const canStart=enabled&&this.options!.startsEnabled&&!!this.options!.configurations&&!!(this.options!.native||this.options!.candidate)&&this.options!.authorId===context.subject.userId&&presets.length>0&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('task:run');
    return capture(TrendReviewStartCapabilitiesSchema,{contractVersion:1,projectKey:context.scope.projectId,enabled,canStart,authorId:enabled?this.options!.authorId:null,presets});
  }
  private async prepare(context:ReturnType<TrendReviewStartApplication['context']>,query:TrendReviewPreparationQuery){
    const options=this.configured(),preset=this.preset(context.scope.projectId,query.role);if(!preset||!options.configurations)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review preparation presets unavailable');
    const analysis=query.analysis,request=analysis.query,textQuery={selector:request.selector,expectedSnapshotRevision:request.expectedSnapshotRevision,expectedWriteVersion:request.expectedWriteVersion,start:request.range?.start??0,...(request.range?{end:request.range.end}:{})};
    if(analysis.mode==='native'&&!options.native||analysis.mode==='candidate'&&!options.candidate)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review source reader unavailable');
    const view=analysis.mode==='native'?await options.native!.text({projectId:context.scope.projectId,subjectId:context.subject.userId},textQuery):await options.candidate!.text({projectId:context.scope.projectId,subject:context.subject,candidateId:analysis.candidateId!,sourceKind:analysis.sourceKind!},textQuery),selected=view.selection;
    if(!request.range&&selected.nextOffset!==null)throw new ProjectApplicationError('INPUT_LIMIT','trend review explicit source range required');
    if(!selected.text||request.mechanisms.some(mechanism=>!selected.text.includes(mechanism)))throw new ProjectApplicationError('INVALID_INPUT','trend mechanism must occur in actual selection');
    const source=capture(TrendReviewSourceSchema,{...view.source,selector:selected.selector,range:{start:selected.start,end:selected.end},textLength:selected.textLength,episodeId:selected.episodeId,voiceKind:selected.voiceKind});
    const configuration=await options.configurations.readConfiguration(context.scope.tenantId,request.configVersion);
    if(configuration.tenantId!==context.scope.tenantId||configuration.configVersion!==request.configVersion)throw new ProjectApplicationError('STORAGE_FAILED','trend review configuration scope');
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,query,source,selectionDigest:trendReviewStartDigest(selected.text),sourceDigest:trendReviewStartDigest({source,text:selected.text}),configHash:configuration.configHash,preset,maxDecisionCalls:4,sourceStatus:'actual_source_preparation',observation:'snapshot_at_read',readOnly:true,evidenceStatus:'not_loaded'};
    return captureTrendReviewPreparation({...body,preparationDigest:trendReviewStartDigest(body)});
  }
  async preparation(input:Context&{command:unknown}){return this.prepare(this.context(input),capture(TrendReviewPreparationQuerySchema,input.command));}
  async sources(input:Context&{command:unknown}){
    const context=this.context(input),options=this.configured(),request=capture(TrendReviewSourcesQuerySchema,input.command),{address,query}=request;
    if(address.mode==='native'&&!options.native?.list||address.mode==='candidate'&&!options.candidate?.list)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review source catalog unavailable');
    const result=address.mode==='native'?await options.native!.list!({projectId:context.scope.projectId,subjectId:context.subject.userId},query):await options.candidate!.list!({projectId:context.scope.projectId,subject:context.subject,candidateId:address.candidateId!,sourceKind:address.sourceKind!},query);
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,address,source:result.source,headDigest:trendReviewStartDigest(result.source),stage:query.stage,items:result.items,total:result.total,nextCursor:result.nextCursor,readOnly:true,sourceStatus:'discovery_metadata'};
    return captureProjectCommand(TrendReviewSourcesSchema,{...body,responseDigest:trendReviewStartDigest(body)},'trend source catalog response',TREND_REVIEW_SOURCE_BYTES);
  }
  async sourceText(input:Context&{command:unknown}){
    const context=this.context(input),options=this.configured(),{address,query}=capture(TrendReviewSourceTextQuerySchema,input.command);
    if(address.mode==='native'&&!options.native||address.mode==='candidate'&&!options.candidate)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review source text unavailable');
    const result=address.mode==='native'?await options.native!.text({projectId:context.scope.projectId,subjectId:context.subject.userId},query):await options.candidate!.text({projectId:context.scope.projectId,subject:context.subject,candidateId:address.candidateId!,sourceKind:address.sourceKind!},query);
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,address,source:result.source,headDigest:trendReviewStartDigest(result.source),selection:result.selection,selectionDigest:trendReviewStartDigest(result.selection.text),readOnly:true,sourceStatus:'actual_source_text'};
    return captureProjectCommand(TrendReviewSourceTextSchema,{...body,responseDigest:trendReviewStartDigest(body)},'trend source text response',TREND_REVIEW_SOURCE_BYTES);
  }
  async configurations(input:Context&{command:unknown}){
    const context=this.context(input),options=this.configured(),query=capture(TrendReviewConfigurationsQuerySchema,input.command),binding={kind:'trend-review-configurations',...context.scope,sessionId:context.subject.sessionId};
    if(!options.configurations?.listConfigurations)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review saved configuration catalog unavailable');
    const after=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({after:IntakeIdSchema})).after:undefined,page=await options.configurations.listConfigurations(context.scope.tenantId,after);
    if(page.items.some((row,index)=>row.version<=(index===0?after??'':page.items[index-1]!.version))||page.next!==null&&(page.items.length!==20||page.next!==page.items.at(-1)!.version))throw new ProjectApplicationError('STORAGE_FAILED','trend configuration catalog order');
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,items:page.items,nextCursor:page.next?encodeReadCursor(binding,{after:page.next}):null,readOnly:true,sourceStatus:'saved_configuration_metadata'};
    return capture(TrendReviewConfigurationsSchema,{...body,responseDigest:trendReviewStartDigest(body)});
  }
  private receipt(context:ReturnType<TrendReviewStartApplication['context']>,registration:Readonly<TrendReviewRegistration>,command:TrendReviewStartCommand){
    return registeredTrendReviewReceipt(context.scope,registration,command);
  }
  private async original(context:ReturnType<TrendReviewStartApplication['context']>,command:TrendReviewStartCommand){const value=await this.configured().registry.read({...context.scope,taskId:command.taskId});return value?this.receipt(context,captureTrendReviewRegistration(value),command):null;}
  private async catalogPage(context:ReturnType<TrendReviewStartApplication['context']>,query:{cursor?:string|undefined},kind:'trend-review-public-catalog'|'trend-review-question-inbox'){
    const options=this.configured(),binding={kind,...context.scope,sessionId:context.subject.sessionId};
    if(!options.registry.catalog)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review saved intent catalog unavailable');
    const after=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({after:TrendReviewRunReceiptSchema.shape.taskId})).after:undefined;
    const raw=await options.registry.catalog({...context.scope,...(after===undefined?{}:{after})});let page:z.infer<typeof TrendReviewRegistryCatalogSchema>;
    try{page=capture(TrendReviewRegistryCatalogSchema,raw);}catch{throw new ProjectApplicationError('STORAGE_FAILED','trend review saved intent catalog data');}
    const later=(left:string,right:string)=>Buffer.compare(Buffer.from(left,'utf8'),Buffer.from(right,'utf8'))>0;
    if(page.items.some((row,index)=>!later(row.taskId,index===0?after??'':page.items[index-1]!.taskId))||page.nextAfterTaskId!==null&&(page.items.length!==20||page.nextAfterTaskId!==page.items.at(-1)!.taskId))throw new ProjectApplicationError('STORAGE_FAILED','trend review saved intent catalog order');
    return {page,binding};
  }
  async catalog(input:Context&{command:unknown}){
    const context=this.context(input),query=capture(TrendReviewCatalogQuerySchema,input.command),{page,binding}=await this.catalogPage(context,query,'trend-review-public-catalog');
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,items:page.items,nextCursor:page.nextAfterTaskId?encodeReadCursor(binding,{after:page.nextAfterTaskId}):null,readOnly:true,sourceStatus:'registered_task_metadata',observation:'snapshot_at_read'};
    return capture(TrendReviewCatalogPageSchema,{...body,responseDigest:trendReviewStartDigest(body)});
  }
  questionInboxCapabilities(input:Context){const context=this.context(input,'capabilities'),enabled=!!this.options&&this.options.projectId===context.scope.projectId&&!!this.options.registry.catalog&&!!this.options.progress;return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled,readOnly:true as const,ownerScoped:true as const};}
  async questionInbox(input:Context&{command:unknown}){
    const context=this.context(input),query=capture(TrendReviewInboxQuerySchema,input.command),options=this.configured(),progress=options.progress;
    if(!progress)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review question inbox journal unavailable');
    const {page,binding}=await this.catalogPage(context,query,'trend-review-question-inbox'),scan={visited:0,legacy:0,notFoundAtRead:0,withoutWaitingQuestion:0,unavailable:0,matched:0};
    const unavailable:Array<{taskId:string;registrationDigest:string;code:'UNAVAILABLE'}>=[];let item:z.infer<typeof TrendReviewInboxPageSchema>['item']=null,last:string|undefined;
    // One complete question per response; at most one bounded catalog page is visited, without unbounded searching.
    for(const meta of page.items){
      scan.visited++;last=meta.taskId;if(meta.kind==='legacy_task'){scan.legacy++;continue;}
      try{
        const stored=await options.registry.read({...context.scope,taskId:meta.taskId});if(!stored)throw new ProjectApplicationError('STORAGE_FAILED','inbox original registration missing');
        const registration=captureTrendReviewRegistration(stored);
        if(registration.tenantId!==context.scope.tenantId||registration.projectId!==context.scope.projectId||registration.subjectId!==context.subject.userId||registration.entry.taskId!==meta.taskId||registration.entryDigest!==meta.registrationDigest||!registration.entry.launch)throw new ProjectApplicationError('STORAGE_FAILED','inbox original registration binding');
        const receipt=this.receipt(context,registration,registration.entry.launch.command),loaded=await loadRegisteredTrendReviewJournal(progress,registration);
        if(loaded.state==='not_found_at_read'){scan.notFoundAtRead++;continue;}
        if(loaded.state!=='recorded')throw new ProjectApplicationError('STORAGE_FAILED','inbox original journal unavailable');
        if(loaded.task.status!=='waiting'){scan.withoutWaitingQuestion++;continue;}
        const waiting=projectTrendReviewQuestions(loaded).filter(gate=>gate.status==='waiting');
        if(waiting.length===0){scan.withoutWaitingQuestion++;continue;}
        if(waiting.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','inbox sequential question gates');
        const preparation=captureProjectCommand(TrendReviewAnswerPreparationSchema,{command:registration.entry.launch.command,receipt,gate:waiting[0]},'inbox original question preparation',TREND_REVIEW_ANSWER_PREPARATION_BYTES);
        item={task:loaded.metadata,preparation};scan.matched=1;break;
      }catch{scan.unavailable++;unavailable.push({taskId:meta.taskId,registrationDigest:meta.registrationDigest,code:'UNAVAILABLE'});}
    }
    const hasMore=scan.visited<page.items.length||page.nextAfterTaskId!==null,nextCursor=hasMore&&last?encodeReadCursor(binding,{after:last}):null;
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,item,scan,unavailable,nextCursor,sourceStatus:'owned_waiting_question_at_read',observation:'separate_reads',readOnly:true,totalPending:'not_loaded'};
    return captureProjectCommand(TrendReviewInboxPageSchema,{...body,responseDigest:projectCommandDigest(body,TREND_REVIEW_INBOX_BYTES,'trend review question inbox response')},'trend review question inbox page',TREND_REVIEW_INBOX_BYTES);
  }
  async selection(input:Context&{command:unknown}){
    const context=this.context(input),query=capture(TrendReviewSelectionQuerySchema,input.command),value=await this.configured().registry.read({...context.scope,taskId:query.taskId});
    if(!value)throw new ProjectApplicationError('NOT_FOUND','owned trend review selection');const registration=captureTrendReviewRegistration(value);
    if(registration.entry.taskId!==query.taskId||registration.entryDigest!==query.expectedRegistrationDigest)throw new ProjectApplicationError('CONFLICT','trend review selected registration changed');
    const launch=registration.entry.launch;if(!launch)throw new ProjectApplicationError('CONFLICT','legacy trend review has no public original preparation');
    const receipt=this.receipt(context,registration,launch.command),body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,launch,receipt,readOnly:true,sourceStatus:'stored_public_trend_review',observation:'snapshot_at_read'};
    return captureProjectCommand(TrendReviewSelectionSchema,{...body,responseDigest:trendReviewStartDigest(body)},'stored trend review selection',TREND_REVIEW_SELECTION_BYTES);
  }
  async record(input:Context&{command:unknown}){const context=this.context(input),command=capture(TrendReviewStartCommandSchema,input.command),original=await this.original(context,command);if(!original)throw new ProjectApplicationError('NOT_FOUND','original trend review intent');return original;}
  async progress(input:Context&{command:unknown}){
    const context=this.context(input),command=capture(TrendReviewStartCommandSchema,input.command),options=this.configured(),stored=await options.registry.read({...context.scope,taskId:command.taskId});
    if(!stored)throw new ProjectApplicationError('NOT_FOUND','original trend review intent');
    const registration=captureTrendReviewRegistration(stored),receipt=this.receipt(context,registration,command);
    return readRegisteredTrendReviewProgress(options.progress,registration,receipt);
  }
  async start(input:Context&{command:unknown}){
    const context=this.context(input,'write'),command=capture(TrendReviewStartCommandSchema,input.command),options=this.configured();
    const original=await this.original(context,command);if(original)return original;
    if(options.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');if(!options.startsEnabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','new trend review starts disabled');
    const preparation=await this.prepare(context,{role:command.role,analysis:command.analysis});
    if(preparation.preparationDigest!==command.expectedPreparationDigest||preparation.preset.digest!==command.expectedPresetDigest)throw new ProjectApplicationError('CONFLICT','trend review frozen preparation changed');
    const resources=[...new Set([command.analysis.query.selector.objectId,...(command.analysis.candidateId?[command.analysis.candidateId]:[])])];
    const entry={taskId:command.taskId,command:{schema:'camery.trend-review-task/v1' as const,projectId:context.scope.projectId,role:command.role,analysis:command.analysis},availableAt:command.availableAt,maxAttempts:8,
      plan:{projectId:context.scope.projectId,nativeProjectId:preparation.source.projectId,subjectId:context.subject.userId,objectIds:resources,allocationId:`trend-allocation_${trendReviewStartDigest({...context.scope,taskId:command.taskId})}`,taskBudget:preparation.preset.taskBudget,allocationBudget:preparation.preset.allocationBudget},launch:{command,preparation}};
    const saved=captureTrendReviewRegistration(await options.registry.put({...context.scope,entry}));return this.receipt(context,saved,command);
  }
  async questions(input:Context&{command:unknown}){
    const context=this.context(input),query=capture(TrendReviewQuestionsQuerySchema,input.command),options=this.configured(),stored=await options.registry.read({...context.scope,taskId:query.command.taskId});
    if(!stored)throw new ProjectApplicationError('NOT_FOUND','original trend review intent');
    const registration=captureTrendReviewRegistration(stored),receipt=this.receipt(context,registration,query.command),loaded=await loadRegisteredTrendReviewJournal(options.progress,registration);
    const common={contractVersion:1,receipt,readOnly:true,sourceStatus:'original_question_gates',observation:'separate_reads',answerActorStatus:'not_loaded',humanDecision:'pending'};
    const respond=(part:Record<string,unknown>)=>{const body={...common,...part};return captureProjectCommand(TrendReviewQuestionsPageSchema,{...body,responseDigest:projectCommandDigest(body,TREND_REVIEW_QUESTIONS_BYTES,'trend review questions response')},'trend review original questions',TREND_REVIEW_QUESTIONS_BYTES);};
    if(loaded.state!=='recorded'){
      if(query.expectedSnapshotDigest!==undefined)throw new ProjectApplicationError('CONFLICT','trend review question journal availability changed');
      return respond({taskState:loaded.state,task:null,planState:'not_read',questionsState:'not_read',snapshotDigest:null,total:null,offset:0,items:[],nextCursor:null});
    }
    const questions=projectTrendReviewQuestions(loaded),snapshotDigest=projectCommandDigest({registrationDigest:registration.entryDigest,questions},TREND_REVIEW_QUESTIONS_SNAPSHOT_BYTES,'trend review questions snapshot');
    if(query.expectedSnapshotDigest!==undefined&&query.expectedSnapshotDigest!==snapshotDigest)throw new ProjectApplicationError('CONFLICT','trend review question gates changed');
    const binding={kind:'trend-review-question-gates',...context.scope,sessionId:context.subject.sessionId,commandDigest:receipt.commandDigest,registrationDigest:registration.entryDigest,snapshotDigest},offset=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({offset:z.int().min(0).max(3)})).offset:0;
    if(offset>=questions.length&&offset!==0)throw new ProjectApplicationError('INVALID_INPUT','trend review question offset');
    const items=questions.slice(offset,offset+1);
    return respond({taskState:'recorded',task:loaded.metadata,planState:loaded.planState,questionsState:'journal_snapshot',snapshotDigest,total:questions.length,offset,items,nextCursor:offset+items.length<questions.length?encodeReadCursor(binding,{offset:offset+items.length}):null});
  }
}
