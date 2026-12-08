import {z} from 'zod';
import {authorize,parseIdentity} from '@camery/access';
import {stepIdempotencyKey} from '@camery/durable';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewReportSchema} from '@camery/ir/trend-review';
import {TrendReviewTaskSchema} from '@camery/ir/trend-review-task';
import {TrendRunQuerySchema,TrendRunHeaderSchema,TrendRunValueQuerySchema,TrendRunValuePageSchema} from '@camery/ir/trend-run';
import type {TrendRunQuery} from '@camery/ir/trend-run';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {editorialBytes} from '../editorial/records.js';
import {trendDigest} from './data.js';
import {exportTrendReviewRun} from './review-delivery.js';
import {trendReviewReportId} from './review-archive.js';
import type {TrendReaderOptions} from './reader-options.js';

interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'trend run request',32768);
const ownerPlan=z.object({command:TrendReviewTaskSchema,plan:z.object({projectId:IntakeIdSchema,subjectId:IntakeIdSchema,nativeProjectId:z.string()})});
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
function fail(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','trend run '+operation);}

/** Read only the existing task delivery. Never run, resume, settle or derive observations from model claims. */
export class TrendRunApplication{
  constructor(private readonly tenantId:string,private readonly options?:TrendReaderOptions){if(options&&options.tenantId!==tenantId)throw new Error('Trend run tenant mismatch');}
  private scope(input:Context){const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');return {tenantId:this.tenantId,projectId,subject};}
  capabilities(input:Context){const scope=this.scope(input);return {contractVersion:1 as const,projectKey:scope.projectId,enabled:!!this.options?.archive&&!!this.options.journal,readOnly:true as const,ownerScoped:true as const};}
  private async load(input:Context,query:TrendRunQuery){
    const context=this.scope(input),scope={tenantId:context.tenantId,projectId:context.projectId,subjectId:context.subject.userId,taskId:query.taskId},archive=this.options?.archive,journal=this.options?.journal;
    if(!archive||!journal)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend run journal unavailable');
    // Establish original archive ownership before even reading task metadata.
    const stored=await archive.read(scope,query.reportId);if(!stored)throw new ProjectApplicationError('NOT_FOUND','owner task trend report');
    const report=captureProjectCommand(TrendReviewReportSchema,stored.report,'trend run original report',67108864);
    if(stored.reportId!==query.reportId||report.source.projectKey!==scope.projectId||trendDigest(report)!==stored.reportDigest)fail('original report binding');
    if(stored.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','trend run original report changed');
    // Other ad-hoc analyses can share a host task scope; only the workflow's own analysis belongs to this run.
    if(trendReviewReportId(scope,stepIdempotencyKey(scope,'trend.analysis'))!==stored.reportId)throw new ProjectApplicationError('NOT_FOUND','workflow trend report');
    const task=await journal.get({tenantId:scope.tenantId,taskId:scope.taskId});if(!task)throw new ProjectApplicationError('NOT_FOUND','trend run task');
    if(task.tenantId!==scope.tenantId||task.taskId!==scope.taskId)fail('task identity');
    const request=captureProjectCommand(TrendReviewTaskSchema,task.input,'trend run stored command',2097152);
    if(request.projectId!==scope.projectId||task.version!==1||task.workflow!==`camery.trends.review.${request.role}`)fail('task command binding');
    const steps=await journal.steps({tenantId:scope.tenantId,taskId:scope.taskId}),host=steps.find(step=>step.key==='trend.host-plan');
    if(!host||host.kind!=='replayable'||host.status!=='completed')throw new ProjectApplicationError('NOT_FOUND','owned trend run plan');
    const plan=captureProjectCommand(ownerPlan,host.input,'trend run owner plan',2097152);
    if(plan.plan.projectId!==scope.projectId||plan.plan.subjectId!==scope.subjectId||plan.plan.nativeProjectId!==report.source.projectId)throw new ProjectApplicationError('NOT_FOUND','owned trend run plan');
    if(trendDigest(plan.command)!==trendDigest(request))fail('host command binding');
    const body={contractVersion:1 as const,tenantId:scope.tenantId,projectKey:scope.projectId,subjectId:scope.subjectId,taskId:scope.taskId,reportId:stored.reportId,reportDigest:stored.reportDigest,sourceStatus:'task_journal_snapshot' as const,budgetCurrentState:'not_loaded' as const,humanDecision:'pending' as const};
    return {context,scope,archive,journal,task,request,body};
  }
  private async delivered(loaded:Awaited<ReturnType<TrendRunApplication['load']>>){
    const delivery=await exportTrendReviewRun({archive:loaded.archive,journal:loaded.journal},loaded.scope);
    if(delivery.archive.reportId!==loaded.body.reportId||delivery.archive.reportDigest!==loaded.body.reportDigest)fail('selected report delivery');
    return {delivery,value:editorialBytes(delivery)};
  }
  async header(input:Context&{command:unknown}){
    const query=capture(TrendRunQuerySchema,input.command),loaded=await this.load(input,query);
    if(loaded.task.status!=='succeeded')return captureProjectCommand(TrendRunHeaderSchema,{...loaded.body,availability:'not_ready',task:{tenantId:loaded.task.tenantId,taskId:loaded.task.taskId,workflow:loaded.task.workflow,version:loaded.task.version,status:loaded.task.status,attempts:loaded.task.attempts,fence:loaded.task.fence},request:loaded.request,receipt:null,deliveryDigest:null,record:null},'trend run pending header',983040);
    const result=await this.delivered(loaded);
    return captureProjectCommand(TrendRunHeaderSchema,{...loaded.body,availability:'ready',task:result.delivery.task,request:result.delivery.request,receipt:result.delivery.receipt,deliveryDigest:result.value.digest,record:{encoding:'base64url-json-utf8',digest:result.value.digest,byteLength:result.value.bytes.length}},'trend run delivery header',983040);
  }
  async value(input:Context&{command:unknown}){
    const query=capture(TrendRunValueQuerySchema,input.command),loaded=await this.load(input,query),result=await this.delivered(loaded);
    if(result.value.digest!==query.expectedDeliveryDigest)throw new ProjectApplicationError('CONFLICT','trend run delivery changed');
    const binding={kind:'trend-run-delivery',...loaded.scope,sessionId:loaded.context.subject.sessionId,reportId:loaded.body.reportId,reportDigest:loaded.body.reportDigest,deliveryDigest:result.value.digest};
    const offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(offset>=result.value.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','trend run delivery offset');const end=Math.min(offset+(query.limit??65536),result.value.bytes.length);
    return captureProjectCommand(TrendRunValuePageSchema,{contractVersion:1,tenantId:loaded.scope.tenantId,projectKey:loaded.scope.projectId,subjectId:loaded.scope.subjectId,taskId:loaded.scope.taskId,reportId:loaded.body.reportId,reportDigest:loaded.body.reportDigest,deliveryDigest:result.value.digest,total:result.value.bytes.length,offset,data:result.value.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<result.value.bytes.length?encodeReadCursor(binding,{offset:end}):null},'trend run value page',983040);
  }
}
