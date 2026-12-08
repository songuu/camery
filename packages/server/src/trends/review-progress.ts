import {z} from 'zod';
import {TrendReviewTaskSchema,TrendReviewRunReceiptSchema} from '@camery/ir/trend-review-task';
import {TrendReviewReportSchema} from '@camery/ir/trend-review';
import {TREND_REVIEW_PROGRESS_BYTES,TrendReviewProgressSchema,TrendReviewProgressTaskSchema,TrendReviewProgressReportSchema} from '@camery/ir/trend-review-progress';
import type {TrendReviewStartReceipt} from '@camery/ir/trend-review-start';
import {stepIdempotencyKey} from '@camery/durable';
import type {DurableStore} from '@camery/durable';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {TrendReviewWorkflowPlanSchema} from './review-workflow.js';
import {trendReviewReportId,type TrendReviewArchive} from './review-archive.js';
import {assertPreparedTrendReviewReport,trendReviewStartDigest} from './review-start-data.js';
import {trendDigest} from './data.js';
import type {TrendReviewRegistration} from './review-task-registry.js';

export interface TrendReviewProgressReaders{readonly journal:Pick<DurableStore,'get'|'steps'>;readonly archive?:Pick<TrendReviewArchive,'read'>}
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Host=z.object({command:TrendReviewTaskSchema,plan:TrendReviewWorkflowPlanSchema,preparationDigest:Hash});
const Pointer=z.object({reportId:TrendReviewProgressReportSchema.shape.reportId,reportDigest:Hash});
function failed(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','registered trend review '+operation);}
function stored<S extends z.ZodType>(schema:S,input:unknown,operation:string,bytes=262144):z.infer<S>{try{return captureProjectCommand(schema,input,'registered trend review '+operation,bytes);}catch{failed(operation);}}
async function read<T>(operation:string,action:()=>Promise<T>):Promise<T>{try{return await action();}catch{failed(operation);}}

/** Shared original task/plan binding for progress and human-question readers. Caller establishes registry ownership first. */
export async function loadRegisteredTrendReviewJournal(readers:TrendReviewProgressReaders|undefined,registration:Readonly<TrendReviewRegistration>){
  const entry=registration.entry,preparation=entry.launch?.preparation;if(!preparation)failed('public preparation missing');
  const scope={tenantId:registration.tenantId,projectId:registration.projectId,subjectId:registration.subjectId,taskId:entry.taskId},key={tenantId:scope.tenantId,taskId:scope.taskId};
  if(!readers)return {state:'not_configured' as const};
  const task=await read('task read',()=>readers.journal.get(key));
  if(!task)return {state:'not_found_at_read' as const};
  const command=stored(TrendReviewTaskSchema,task.input,'original task command');
  if(task.tenantId!==scope.tenantId||task.taskId!==scope.taskId||task.workflow!==`camery.trends.review.${entry.command.role}`||task.version!==1||task.maxAttempts!==entry.maxAttempts||trendReviewStartDigest(command)!==trendReviewStartDigest(entry.command))failed('original task binding');
  let availableAt:string|null;try{availableAt=task.availableAt===null?null:task.availableAt.toISOString();}catch{failed('task time');}
  const metadata=stored(TrendReviewProgressTaskSchema,{tenantId:task.tenantId,taskId:task.taskId,workflow:task.workflow,version:task.version,status:task.status,attempts:task.attempts,fence:task.fence,availableAt},'task metadata');
  const steps=await read('journal read',()=>readers.journal.steps(key));
  if(!Array.isArray(steps)||steps.length>32||new Set(steps.map(step=>step.key)).size!==steps.length)failed('bounded journal');
  const host=steps.find(step=>step.key==='trend.host-plan'),analysis=steps.find(step=>step.key==='trend.analysis');
  if(host){const actual=stored(Host,host.input,'original host plan');if(host.kind!=='replayable'||trendReviewStartDigest(actual.command)!==trendReviewStartDigest(entry.command)||trendReviewStartDigest(actual.plan)!==trendReviewStartDigest(entry.plan)||actual.preparationDigest!==preparation.preparationDigest)failed('original host plan binding');}
  const planState=host?.status==='completed'?'recorded':'not_recorded';
  return {state:'recorded' as const,scope,key,entry,preparation,task,command,metadata,steps,host,analysis,planState};
}
/** Caller establishes original registry ownership and exact public command before any journal access. */
export async function readRegisteredTrendReviewProgress(readers:TrendReviewProgressReaders|undefined,registration:Readonly<TrendReviewRegistration>,receipt:TrendReviewStartReceipt){
  const common={contractVersion:1,receipt,readOnly:true,observation:'separate_reads',sourceStatus:'registered_task_progress',budgetCurrentState:'not_loaded',humanDecision:'pending'};
  const respond=(part:unknown)=>{const body={...common,...stored(z.record(z.string(),z.unknown()),part,'progress fields',TREND_REVIEW_PROGRESS_BYTES)};return stored(TrendReviewProgressSchema,{...body,responseDigest:trendReviewStartDigest(body)},'progress response',TREND_REVIEW_PROGRESS_BYTES);};
  const loaded=await loadRegisteredTrendReviewJournal(readers,registration);
  if(loaded.state!=='recorded')return respond({taskState:loaded.state,task:null,planState:'not_read',reportState:'not_read',report:null});
  const {scope,key,preparation,task,command,metadata,analysis,planState}=loaded;
  if(analysis&&analysis.kind!=='replayable')failed('analysis kind');
  if(analysis?.status!=='completed'){
    if(task.status==='succeeded')failed('terminal analysis missing');
    return respond({taskState:'recorded',task:metadata,planState,reportState:'not_recorded',report:null});
  }
  if(planState!=='recorded')failed('completed analysis plan');
  const pointer=stored(Pointer,analysis.output,'analysis report pointer');
  if(pointer.reportId!==trendReviewReportId(scope,stepIdempotencyKey(key,'trend.analysis')))failed('workflow report identity');
  if(task.status==='succeeded'){
    const terminal=stored(TrendReviewRunReceiptSchema,task.output,'terminal run receipt');
    if(terminal.tenantId!==scope.tenantId||terminal.projectId!==scope.projectId||terminal.subjectId!==scope.subjectId||terminal.taskId!==scope.taskId||terminal.role!==command.role||terminal.report.reportId!==pointer.reportId||terminal.report.reportDigest!==pointer.reportDigest)failed('terminal report pointer');
  }
  if(!readers?.archive)return respond({taskState:'recorded',task:metadata,planState,reportState:'reader_unavailable',report:null});
  const archived=await read('archive read',()=>readers.archive!.read(scope,pointer.reportId));if(!archived)failed('completed analysis archive missing');
  const report=stored(TrendReviewReportSchema,archived.report,'actual archived report',67108864);
  if(archived.reportId!==pointer.reportId||archived.reportDigest!==pointer.reportDigest||trendDigest(report)!==archived.reportDigest||report.source.projectKey!==scope.projectId||report.analysis.configVersion!==command.analysis.query.configVersion||report.results.length!==command.analysis.query.mechanisms.length||report.results.some((result,index)=>result.segment.mechanism!==command.analysis.query.mechanisms[index]||result.minDistinctItems!==command.analysis.query.minDistinctItems))failed('archive binding');
  assertPreparedTrendReviewReport(preparation,report);
  const address=stored(TrendReviewProgressReportSchema,{taskId:scope.taskId,reportId:archived.reportId,reportDigest:archived.reportDigest,requestDigest:archived.requestDigest,createdAt:archived.createdAt},'actual report address');
  return respond({taskState:'recorded',task:metadata,planState,reportState:'available',report:address});
}
