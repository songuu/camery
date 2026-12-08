import {z} from 'zod';
import {AgentError,Name,type HostTool,type ToolContext,type ToolResult} from '@camery/agents';
import {authorize,parseIdentity,type SessionIdentity} from '@camery/access';
import {StableId} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewAnalysisCommandSchema} from '@camery/ir/trend-review-task';
import {TrendReviewReadQuerySchema,TrendReviewReportSchema} from '@camery/ir/trend-review';
import type {TrendReviewReport} from '@camery/ir/trend-review';
import {snapshotJson} from '@camery/methods/json';
import type {NativeTrendApplication} from './native-application.js';
import type {CandidateTrendApplication} from './candidate-application.js';
import type {ArchivedTrendReview,TrendReviewArchive,TrendReviewScope} from './review-archive.js';
import {archivedTrendReviewMetadata as metadata} from './review-archive.js';
import {projectTrendReviewPage,TrendReviewProjectionError} from './review-projection.js';
import {TrendsError} from './contracts.js';
import {trendDigest,trendSnapshot,trendInstant} from './data.js';
import {TREND_ANALYZE_TOOL_INPUT,TREND_ANALYZE_TOOL_OUTPUT,TREND_READ_TOOL_INPUT,TREND_READ_TOOL_OUTPUT} from './agent-tool-contracts.js';

export interface TrendReviewToolOptions{
  scope:{tenantId:string;projectId:string;taskId:string;nativeProjectId:string};
  native:Pick<NativeTrendApplication,'analyze'>;candidate:Pick<CandidateTrendApplication,'analyze'>;archive:TrendReviewArchive;
  /** Existing host resolves a fresh session for each invocation; no anonymous or captured-session default. */
  resolveSubject(context:Readonly<ToolContext>):Promise<SessionIdentity>;
  currency?:string;
  now?:()=>string;
}
const Scope=z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,taskId:Name,nativeProjectId:StableId.refine(value=>value.length===26)});
const Analyze=TrendReviewAnalysisCommandSchema;
type Json=ToolResult['output'];
const VERSION='1.0.0';
function capture<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{const parsed=schema.safeParse(trendSnapshot(input));if(!parsed.success)throw new TrendsError('INVALID_INPUT','trend tool command');return parsed.data;}
function json(input:unknown):Json{try{return JSON.parse(JSON.stringify(snapshotJson(input,32_768,100_000))) as Json;}catch{throw new TrendsError('SOURCE_LIMIT','trend tool context response');}}

/** Explicitly registered internal read tools. Reports are cached artifacts; no tool mutates a draft, lock, adoption or budget. */
export function createTrendReviewTools(options:TrendReviewToolOptions):readonly HostTool[]{
  const pinned=capture(Scope,options.scope),currency=capture(z.string().regex(/^[A-Z]{3}$(?![\s\S])/),options.currency??'USD');
  const authority=async(context:Readonly<ToolContext>):Promise<{scope:TrendReviewScope;subject:SessionIdentity}>=>{
    context.signal.throwIfAborted();if(context.tenantId!==pinned.tenantId||context.projectId!==pinned.projectId||context.taskId!==pinned.taskId)throw new AgentError('OBJECT_SCOPE_DENIED');
    const subject=parseIdentity(await options.resolveSubject(context));authorize(subject,pinned.tenantId,pinned.projectId,'project:read');context.signal.throwIfAborted();
    return {scope:{tenantId:pinned.tenantId,projectId:pinned.projectId,taskId:pinned.taskId,subjectId:subject.userId},subject};
  };
  const checkReport=(value:ArchivedTrendReview)=>{if(value.report.source.projectKey!==pinned.projectId||value.report.source.projectId!==pinned.nativeProjectId)throw new TrendsError('STORAGE_FAILED','tool archived source binding');return value;};
  const definition=(name:string,description:string,inputSchema:HostTool['definition']['inputSchema'],outputSchema:HostTool['definition']['outputSchema']):HostTool['definition']=>({name,version:VERSION,description,inputSchema,outputSchema,effect:'read',objectType:'trend-review',reservation:{tokens:0,costMicros:0},currency});
  const analyze:HostTool={
    definition:definition('camery.trends.analyze','Analyze exact native or owner-resolved candidate text against recorded trends. Full rule totals are archived; returns a report pointer. Use the bounded trend-review agent profile for evidence samples. Never claim all evidence was read. Human review remains pending.',TREND_ANALYZE_TOOL_INPUT,TREND_ANALYZE_TOOL_OUTPUT),
    resources(input){const command=capture(Analyze,input);return [...new Set([command.query.selector.objectId,...(command.candidateId?[command.candidateId]:[])])];},
    outputResources(output){return [capture(z.strictObject({objectId:StableId}).passthrough(),output).objectId];},
    async execute(input,context){
      const command=capture(Analyze,input),{scope,subject}=await authority(context),requestDigest=trendDigest({version:VERSION,scope,nativeProjectId:pinned.nativeProjectId,command}),old=await options.archive.find(scope,context.idempotencyKey,requestDigest);
      let archived:ArchivedTrendReview;
      if(old)archived=checkReport(old);
      else{
        const value=command.mode==='native'?await options.native.analyze({projectId:pinned.projectId,subjectId:subject.userId},command.query):await options.candidate.analyze({projectId:pinned.projectId,subject,candidateId:command.candidateId!,sourceKind:command.sourceKind!},command.query);
        const report:TrendReviewReport=capture(TrendReviewReportSchema,value);
        if(report.source.projectId!==pinned.nativeProjectId||report.source.projectKey!==pinned.projectId||report.source.selector.objectId!==command.query.selector.objectId||(report.source.kind==='candidate_preview')!==(command.mode==='candidate')||report.source.kind==='candidate_preview'&&(report.source.candidate.candidateId!==command.candidateId||report.source.candidate.sourceKind!==command.sourceKind))throw new TrendsError('STORAGE_FAILED','tool analysis source binding');
        context.signal.throwIfAborted();archived=checkReport(await options.archive.save(scope,context.idempotencyKey,requestDigest,report,trendInstant(options.now?.()??new Date().toISOString())));
      }
      context.signal.throwIfAborted();return {output:json({...metadata(archived),replayed:archived.replayed,mechanismCount:archived.report.results.length,matchCount:archived.report.results.reduce((sum,result)=>sum+result.matches.length,0)}),usage:{tokens:0,costMicros:0}};
    },
  };
  const read:HostTool={
    definition:definition('camery.trends.read-report','Read a bounded evidence sample from an archived full analysis. Copy nextOffset as offset for a later page. Do not exhaust a large archive in one agent context: use the bounded trend-review profile and disclose unread evidence. Captured source state is historical.',TREND_READ_TOOL_INPUT,TREND_READ_TOOL_OUTPUT),
    resources(input){const query=capture(TrendReviewReadQuerySchema,input);return [...new Set([query.objectId,...(query.candidateId?[query.candidateId]:[])])];},
    outputResources(output){return [capture(z.strictObject({objectId:StableId}).passthrough(),output).objectId];},
    async execute(input,context){
      const query=capture(TrendReviewReadQuerySchema,input),{scope}=await authority(context),stored=await options.archive.read(scope,query.reportId);if(!stored)throw new TrendsError('NOT_FOUND','archived trend review');const value=checkReport(stored),address=metadata(value);
      if(address.objectId!==query.objectId||address.candidateId!==query.candidateId)throw new AgentError('OBJECT_SCOPE_DENIED');
      let page:ReturnType<typeof projectTrendReviewPage>;try{page=projectTrendReviewPage(value.report,query,28_672);}catch(error){if(error instanceof TrendReviewProjectionError)throw new TrendsError(error.code,error.operation);throw error;}
      context.signal.throwIfAborted();return {output:json({...address,...page}),usage:{tokens:0,costMicros:0}};
    },
  };
  return Object.freeze([analyze,read]);
}
