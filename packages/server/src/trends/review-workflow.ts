import {z} from 'zod';
import {AgentRegistry,ToolRegistry,AgentRuntime,AgentRunReportSchema,AgentError,BudgetSchema,Name,createBudgetedAgentWorkflow} from '@camery/agents';
import type {BudgetLedger,BudgetedRunPlan,DecisionDriver,HostTool,QuestionInbox,RunBinding,ToolContext} from '@camery/agents';
import {parseIdentity,authorize,AccessError} from '@camery/access';
import type {SessionIdentity} from '@camery/access';
import {StableId} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewAnalysisCommandSchema,TrendReviewTaskSchema} from '@camery/ir/trend-review-task';
import {TrendReviewReadQuerySchema} from '@camery/ir/trend-review';
import {canonical,digest,outputValidator} from '@camery/methods';
import type {MethodPin} from '@camery/methods';
import type {TrendReviewPreparation} from '@camery/ir/trend-review-start';
import {assertPreparedTrendReviewReport} from './review-start-data.js';
import {stepIdempotencyKey} from '@camery/durable';
import type {DurableStore,Json,Step,TaskKey,Workflow,WorkflowContext} from '@camery/durable';
import type {NativeTrendApplication} from './native-application.js';
import type {CandidateTrendApplication} from './candidate-application.js';
import type {ArchivedTrendReview,TrendReviewArchive} from './review-archive.js';
import {archivedTrendReviewMetadata,trendReviewReportId} from './review-archive.js';
import {createTrendReviewTools} from './agent-tools.js';
import {TREND_READ_TOOL_OUTPUT} from './agent-tool-contracts.js';
import {projectTrendReviewPage} from './review-projection.js';
import {createTrendReviewAgentDefinition,runTrendReviewAgent} from './review-agent.js';
import {projectTrendReviewRun,TrendReviewRunError} from './review-run-projection.js';
import type {ObservedTrendPage} from './review-run-projection.js';
import {TrendsError} from './contracts.js';
import {trendSnapshot} from './data.js';

export const TrendReviewWorkflowPlanSchema=z.strictObject({projectId:IntakeIdSchema,nativeProjectId:StableId.refine(value=>value.length===26),subjectId:IntakeIdSchema,objectIds:z.array(Name).min(1).max(1000).refine(values=>new Set(values).size===values.length),allocationId:Name,taskBudget:BudgetSchema,allocationBudget:BudgetSchema,logicalTaskId:Name.optional()});
const Plan=TrendReviewWorkflowPlanSchema;
export type TrendReviewWorkflowPlan=z.infer<typeof Plan>;
export interface TrendReviewDriverContext{readonly agents:AgentRegistry;readonly tools:ToolRegistry;readonly agent:MethodPin}
export interface TrendReviewWorkflowOptions{
  tenantId:string;role:'development'|'screening';ledger:BudgetLedger;journal:Pick<DurableStore,'steps'>;
  native:Pick<NativeTrendApplication,'analyze'>;candidate:Pick<CandidateTrendApplication,'analyze'>;archive:TrendReviewArchive;
  planFor(task:Readonly<TaskKey>):Promise<TrendReviewWorkflowPlan>;
  driverFor(task:Readonly<TaskKey>,plan:Readonly<TrendReviewWorkflowPlan>,registered:Readonly<TrendReviewDriverContext>):Promise<DecisionDriver>;
  resolveSubject(context:Readonly<ToolContext>):Promise<SessionIdentity>;
  preparationFor?(task:Readonly<TaskKey>):Promise<TrendReviewPreparation|null>;
  questions?:QuestionInbox;now?:()=>string;
}
function json(input:unknown):Json{return JSON.parse(canonical(input)) as Json;}
function capture<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{const parsed=schema.safeParse(trendSnapshot(input));if(!parsed.success)throw new TrendsError('INVALID_INPUT','trend workflow data');return parsed.data;}
const Pointer=z.object({reportId:z.string().regex(/^review_[a-f0-9]{64}$(?![\s\S])/),objectId:StableId,candidateId:StableId.nullable()}).passthrough();
const readOutput=outputValidator(TREND_READ_TOOL_OUTPUT);

/** The host retains the original availableAt as well as task ID; retrying enqueue must not invent a new schedule time. */
export async function enqueueTrendReviewTask(durable:Pick<DurableStore,'enqueue'>,input:{tenantId:string;taskId:string;command:unknown;availableAt:string;maxAttempts?:number}){
  const value=capture(z.strictObject({tenantId:IntakeIdSchema,taskId:Name,command:TrendReviewTaskSchema,availableAt:z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))),maxAttempts:z.number().int().min(1).max(100).default(8)}),input);
  return durable.enqueue({tenantId:value.tenantId,taskId:value.taskId,workflow:`camery.trends.review.${value.command.role}`,version:1,input:json(value.command),availableAt:new Date(value.availableAt),maxAttempts:value.maxAttempts});
}

/** Link only completed real tool pages to their span hashes, input queries and immutable archived values. */
function observedPages(agent:z.infer<typeof AgentRunReportSchema>,steps:Step[],readPin:MethodPin,archived:ArchivedTrendReview):ObservedTrendPage[]{
  const pages:ObservedTrendPage[]=[];
  for(const [index,span] of agent.spans.entries()){
    if(span.kind!=='tool'||span.name!==readPin.id)continue;
    const step=steps.find(row=>row.key===`agent.${index}.tool`);
    if(!step||step.status!=='completed'||step.kind!=='replayable'||span.pin!==readPin.digest||digest(step.output)!==span.outputDigest)throw new TrendsError('STORAGE_FAILED','trend tool journal binding');
    const envelope=step.output as Record<string,unknown>|null,source=step.input as Record<string,unknown>|null,call=source?.['input'] as Record<string,unknown>|null;
    if(!envelope||!source||!call||source['name']!==readPin.id||source['pin']!==readPin.digest||digest(call)!==span.inputDigest)throw new TrendsError('STORAGE_FAILED','trend tool input journal');
    if(envelope['kind']==='error')continue;
    if(envelope['kind']!=='result'||envelope['outcome']!=='not_applicable'||!readOutput.safeParse(envelope['output']).success)throw new TrendsError('STORAGE_FAILED','trend tool result envelope');
    const query=capture(TrendReviewReadQuerySchema,call['input']),page=projectTrendReviewPage(archived.report,query,28_672),expected={...archivedTrendReviewMetadata(archived),...page};
    if(query.reportId!==archived.reportId||canonical(expected)!==canonical(envelope['output']))throw new TrendsError('STORAGE_FAILED','trend tool page receipt');
    pages.push({section:page.section,mechanismIndex:page.section==='mechanisms'?null:query.mechanismIndex??null,offset:page.offset,returned:page.returned,total:page.total,mechanismIndexes:page.data.mechanisms.map(row=>row.index)});
  }
  return pages;
}

class BoundedTrendRuntime extends AgentRuntime{
  constructor(private readonly trendAgents:AgentRegistry,private readonly trendTools:ToolRegistry,driver:DecisionDriver,private readonly prepare:(context:WorkflowContext,binding:RunBinding)=>Promise<Json>,questions?:QuestionInbox){super(trendAgents,trendTools,driver,undefined,questions);}
  override async run(pin:MethodPin,_input:Parameters<AgentRuntime['run']>[1],binding:RunBinding,context:WorkflowContext){
    const prepared=await this.prepare(context,binding);
    return runTrendReviewAgent({agents:this.trendAgents,tools:this.trendTools,runtime:{run:(...args)=>super.run(...args)}},pin,prepared,binding,context);
  }
}

/** A real budgeted Durable workflow. Host plans, drivers and existing session resolvers remain explicit dependencies. */
export function createTrendReviewWorkflow(options:TrendReviewWorkflowOptions):Workflow{
  const tenantId=capture(IntakeIdSchema,options.tenantId),role=capture(z.enum(['development','screening']),options.role),name=`camery.trends.review.${role}`;
  return {name,version:1,async run(input,context){
    const command=capture(TrendReviewTaskSchema,input),plan=capture(Plan,await options.planFor(context.task)),preparation=options.preparationFor?await options.preparationFor(context.task):null;
    if(context.task.tenantId!==tenantId||command.projectId!==plan.projectId||command.role!==role)throw new AgentError('SCOPE_DENIED');
    if(plan.taskBudget.maxSteps>8||plan.allocationBudget.maxSteps>8||plan.taskBudget.currency!==plan.allocationBudget.currency)throw new AgentError('INVALID_BINDING');
    const resources=[...new Set([command.analysis.query.selector.objectId,...(command.analysis.candidateId?[command.analysis.candidateId]:[])])];
    if(resources.some(value=>!plan.objectIds.includes(value)))throw new AgentError('OBJECT_SCOPE_DENIED');
    const resolve=async(toolContext:Readonly<ToolContext>)=>{
      const subject=parseIdentity(await options.resolveSubject(toolContext));if(subject.userId!==plan.subjectId)throw new AccessError('FORBIDDEN');authorize(subject,tenantId,plan.projectId,'project:read');return subject;
    };
    await resolve({tenantId,projectId:plan.projectId,taskId:context.task.taskId,objectIds:resources,idempotencyKey:stepIdempotencyKey(context.task,'trend.authority'),signal:context.signal});
    const agents=new AgentRegistry(),tools=new ToolRegistry();
    const archiveScope={tenantId,projectId:plan.projectId,taskId:context.task.taskId,subjectId:plan.subjectId},analysisOperationKey=stepIdempotencyKey(context.task,'trend.analysis'),expectedReportId=trendReviewReportId(archiveScope,analysisOperationKey);
    const hostTools=createTrendReviewTools({scope:{tenantId,projectId:plan.projectId,taskId:context.task.taskId,nativeProjectId:plan.nativeProjectId},native:options.native,candidate:options.candidate,archive:options.archive,resolveSubject:resolve,currency:plan.taskBudget.currency,...(options.now?{now:options.now}:{})});
    const initial=hostTools[0]!;
    const pinnedAnalyze:HostTool={...initial,async execute(value,toolContext){if(canonical(capture(TrendReviewAnalysisCommandSchema,value))!==canonical(command.analysis))throw new AgentError('TOOL_INPUT_INVALID');return initial.execute(value,{...toolContext,idempotencyKey:analysisOperationKey});}};
    const originalRead=hostTools[1]!,pinnedRead:HostTool={...originalRead,async execute(value,toolContext){if(capture(TrendReviewReadQuerySchema,value).reportId!==expectedReportId)throw new AgentError('OBJECT_SCOPE_DENIED');return originalRead.execute(value,toolContext);}};
    const pins=[tools.register(pinnedAnalyze),tools.register(pinnedRead)],definition=createTrendReviewAgentDefinition({role,tools:pins,maxTokens:plan.taskBudget.maxTokens,maxCostMicros:plan.taskBudget.maxCostMicros,currency:plan.taskBudget.currency}),agentPin=agents.register(definition);
    // The real model driver must compile this actual profile/tool registry, preserving the same original pins on replay.
    const driver=await options.driverFor(context.task,plan,Object.freeze({agents,tools,agent:agentPin}));
    if(driver.currency!==plan.taskBudget.currency)throw new AgentError('CURRENCY_MISMATCH');
    if(driver.evidence==='live_model'&&(!driver.model||typeof driver.requestDigest!=='function'))throw new AgentError('MODEL_BINDING');
    if(driver.model&&(driver.model.tenantId!==tenantId||driver.model.modelTier!=='balanced'))throw new AgentError('MODEL_BINDING');
    const descriptor={identity:driver.identity,digest:driver.digest,evidence:driver.evidence,reservation:driver.reservation,currency:driver.currency,...(driver.model?{model:driver.model}:{})};
    await context.step('trend.host-plan',{kind:'replayable',input:json({command,plan,agent:agentPin,driver:descriptor,...(preparation?{preparationDigest:preparation.preparationDigest}:{})})},async()=>null);
    let pointer:z.infer<typeof Pointer>|null=null;
    const runtime=new BoundedTrendRuntime(agents,tools,driver,async(ctx,binding)=>{
      const registered=tools.resolve(pins[0]!);
      const raw=await ctx.step('trend.analysis',{kind:'replayable',input:json({analysis:command.analysis,agent:agentPin})},async effect=>{
        const request=json(command.analysis);if(!registered.validateInput(request))throw new AgentError('TOOL_INPUT_INVALID');
        const result=await registered.execute(request,{tenantId,projectId:plan.projectId,taskId:ctx.task.taskId,objectIds:resources,idempotencyKey:effect.idempotencyKey,signal:effect.signal});
        if(!registered.validateOutput(result.output)||result.usage.tokens!==0||result.usage.costMicros!==0)throw new AgentError('TOOL_OUTPUT_INVALID');return result.output;
      });
      pointer=capture(Pointer,raw);
      if(pointer.reportId!==expectedReportId)throw new TrendsError('STORAGE_FAILED','trend prepared archive identity');
      const stored=await options.archive.read({tenantId,projectId:plan.projectId,taskId:ctx.task.taskId,subjectId:plan.subjectId},pointer.reportId);if(!stored)throw new TrendsError('STORAGE_FAILED','trend agent source excerpt');
      const report=stored.report,first=report.results[0];if(!first)throw new TrendsError('STORAGE_FAILED','trend agent source selection');
      if(preparation)assertPreparedTrendReviewReport(preparation,report);
      const center=first.segmentPositions[0]?.start??0;let start=Math.max(0,center-400),end=Math.min(first.segment.text.length,start+2000);
      const split=(index:number)=>index>0&&index<first.segment.text.length&&first.segment.text.charCodeAt(index-1)>=0xD800&&first.segment.text.charCodeAt(index-1)<=0xDBFF&&first.segment.text.charCodeAt(index)>=0xDC00&&first.segment.text.charCodeAt(index)<=0xDFFF;
      if(split(start))start++;if(split(end))end--;
      return json({schema:'camery.trend-review-agent-input/v1',projectId:plan.projectId,role,analysisAlreadyStored:true,report:pointer,analysisCommandDigest:digest(command.analysis),allocationId:binding.allocationId,sourceExcerpt:{text:first.segment.text.slice(start,end),field:report.source.selector.field,fieldTextLength:report.source.textLength,objectId:report.source.selector.objectId,objectVersion:report.source.selector.objectVersion,start:report.source.range.start+start,end:report.source.range.start+end,selectedStart:report.source.range.start,selectedEnd:report.source.range.end,isCompleteSelection:start===0&&end===first.segment.text.length}});
    },options.questions);
    const budgetPlan:BudgetedRunPlan={projectId:plan.projectId,logicalTaskId:plan.logicalTaskId??context.task.taskId,objectIds:resources,stage:role==='development'?'development':'review',writers:[],taskBudget:plan.taskBudget,allocationId:plan.allocationId,allocationBudget:plan.allocationBudget};
    const budgeted=createBudgetedAgentWorkflow({name,version:1,runtime,agent:agentPin,ledger:options.ledger,planFor:async()=>budgetPlan}),agent=AgentRunReportSchema.parse(await budgeted.run(json(command),context));
    if(!pointer)throw new TrendsError('STORAGE_FAILED','trend analysis pointer missing');
    const actualPointer=capture(Pointer,pointer);
    return context.step('trend.run-receipt',{kind:'replayable',input:json({reportId:actualPointer.reportId,agentReportDigest:digest(agent),agent:agentPin})},async()=>{
      const scope={tenantId,projectId:plan.projectId,taskId:context.task.taskId,subjectId:plan.subjectId},archived=await options.archive.read(scope,actualPointer.reportId);if(!archived)throw new TrendsError('STORAGE_FAILED','trend run archived report');
      if(archived.report.source.projectId!==plan.nativeProjectId||archived.report.source.selector.objectId!==command.analysis.query.selector.objectId)throw new TrendsError('STORAGE_FAILED','trend run native source');
      const pages=observedPages(agent,await options.journal.steps(context.task),pins[1]!,archived);
      try{return json(projectTrendReviewRun({scope,role,archived,agent,pages,agentPin}));}catch(error){if(error instanceof TrendReviewRunError)throw new TrendsError('STORAGE_FAILED',error.operation);throw error;}
    });
  }};
}
