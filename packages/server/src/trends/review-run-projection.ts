import {z} from 'zod';
import {AgentRunReportSchema,type AgentRunReport} from '@camery/agents';
import {Pin,type MethodPin} from '@camery/methods';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewReportSchema} from '@camery/ir/trend-review';
import {TrendReviewTaskSchema,TrendReviewRunReceiptSchema,type TrendReviewRunReceipt} from '@camery/ir/trend-review-task';
import type {ArchivedTrendReview} from './review-archive.js';
import {trendDigest,trendSnapshot} from './data.js';

export interface ObservedTrendPage{
  section:'mechanisms'|'matches'|'source_positions';mechanismIndex:number|null;offset:number;returned:number;total:number;mechanismIndexes:number[];
}
export interface ProjectTrendReviewRunInput{
  scope:{tenantId:string;projectId:string;taskId:string;subjectId:string};role:'development'|'screening';
  archived:ArchivedTrendReview;agent:AgentRunReport;pages:ObservedTrendPage[];agentPin:MethodPin;
}
export class TrendReviewRunError extends Error{
  override readonly name='TrendReviewRunError';
  constructor(readonly code:'INVALID_INPUT'|'SOURCE_LIMIT'|'STORAGE_FAILED',readonly operation:string){super(`Trend review run ${operation} failed (${code})`);}
}
const count=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Scope=z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,taskId:TrendReviewRunReceiptSchema.shape.taskId,subjectId:IntakeIdSchema});
const Archive=z.strictObject({reportId:TrendReviewRunReceiptSchema.shape.report.shape.reportId,requestDigest:hash,reportDigest:hash,createdAt:z.iso.datetime({precision:3}),replayed:z.boolean(),report:TrendReviewReportSchema});
const Page=z.strictObject({section:z.enum(['mechanisms','matches','source_positions']),mechanismIndex:count.max(15).nullable(),offset:count,returned:count.max(50),total:count,mechanismIndexes:z.array(count.max(15)).max(16)});
const Output=z.strictObject({
  reportId:TrendReviewRunReceiptSchema.shape.report.shape.reportId,mechanismsReviewed:count.max(16),selectedEvidenceRows:count.max(150),fullEvidenceReviewed:z.literal(false),
  limitations:z.string().min(1).max(2000).refine(value=>value.isWellFormed()&&!value.includes('\0')),
  advice:z.string().min(1).max(4000).refine(value=>value.isWellFormed()&&!value.includes('\0')),humanDecision:z.literal('pending'),
});
function capture<S extends z.ZodType>(schema:S,value:unknown,operation:string,code:'INVALID_INPUT'|'STORAGE_FAILED'='INVALID_INPUT'):z.infer<S>{
  try{const parsed=schema.safeParse(trendSnapshot(value));if(parsed.success)return parsed.data;}catch{/* Dependency diagnostics and source text do not become public error messages. */}
  throw new TrendReviewRunError(code,operation);
}
function failed(operation:string):never{throw new TrendReviewRunError('STORAGE_FAILED',operation);}

/** Pages come only from host-verified Durable tool steps; model self-reports never contribute observed indexes. */
export function projectTrendReviewRun(input:ProjectTrendReviewRunInput):TrendReviewRunReceipt{
  const scope=capture(Scope,input.scope,'scope'),role=capture(TrendReviewTaskSchema.shape.role,input.role,'role');
  const pin=capture(Pin,input.agentPin,'agent pin'),agent=capture(AgentRunReportSchema,input.agent,'actual agent report','STORAGE_FAILED');
  const archived=capture(Archive,input.archived,'archived report','STORAGE_FAILED'),report=archived.report,pages=capture(z.array(Page).max(8),input.pages,'observed pages','STORAGE_FAILED');
  if(report.source.projectKey!==scope.projectId||trendDigest(report)!==archived.reportDigest)failed('archive source binding');
  if(pin.id!==`trend-${role}`||agent.agent.id!==pin.id||agent.agent.version!==pin.version||agent.agent.digest!==pin.digest)failed('actual agent pin binding');
  if(agent.steps>8)throw new TrendReviewRunError('SOURCE_LIMIT','bounded agent steps');
  if(agent.steps!==agent.spans.length||new Set(agent.spans.map(span=>span.id)).size!==agent.spans.length)failed('actual agent step spans');
  if((agent.state==='candidate')!==(agent.reason===null)||agent.state==='candidate'&&(agent.steps===0||agent.spans.at(-1)?.kind!=='decision'))failed('actual agent outcome');
  let tokens=0,costMicros=0,unknown=false,readSpans=0;
  for(const [index,span] of agent.spans.entries()){
    if(index%2===0?span.kind!=='decision':span.kind==='decision')failed('actual agent span order');
    if(span.kind==='tool'){
      if(!['camery.trends.analyze','camery.trends.read-report'].includes(span.name))failed('actual trend tool span');
      if(span.name==='camery.trends.read-report')readSpans++;
    }
    if(span.usage.tokens!==null&&span.usage.tokens!==span.charged.tokens||span.usage.costMicros!==null&&span.usage.costMicros!==span.charged.costMicros)failed('actual agent span charges');
    tokens+=span.charged.tokens;costMicros+=span.charged.costMicros;unknown ||=span.usage.tokens===null||span.usage.costMicros===null;
  }
  if(!Number.isSafeInteger(tokens)||!Number.isSafeInteger(costMicros)||tokens!==agent.charged.tokens||costMicros!==agent.charged.costMicros||unknown!==agent.usageUnknown)failed('actual agent accumulated charges');
  if(pages.length>readSpans)failed('observed page span count');
  const observedMechanisms=new Set<number>(),mechanismSummaries=new Set<number>();
  const observed=report.results.map(()=>({matches:new Set<number>(),positions:new Set<number>()}));
  for(const page of pages){
    if(page.offset>page.total||page.returned>page.total-page.offset||page.returned===0&&page.offset<page.total)failed('observed page range');
    if(page.section==='mechanisms'){
      if(page.mechanismIndex!==null||page.total!==report.results.length||page.mechanismIndexes.length!==page.returned||page.mechanismIndexes.some((index,offset)=>index!==page.offset+offset))failed('observed mechanism page');
      for(const index of page.mechanismIndexes){observedMechanisms.add(index);mechanismSummaries.add(index);}
    }else{
      const index=page.mechanismIndex,entry=index===null?undefined:report.results[index],seen=index===null?undefined:observed[index];
      if(!entry||!seen||index===null||page.mechanismIndexes.length!==0)failed('observed evidence mechanism');
      const total=page.section==='matches'?entry.matches.length:entry.sourcePositions.length;
      if(page.total!==total)failed('observed complete evidence total');
      observedMechanisms.add(index);
      const indexes=page.section==='matches'?seen.matches:seen.positions;
      for(let offset=page.offset;offset<page.offset+page.returned;offset++)indexes.add(offset);
    }
  }
  let state:'advisory'|'blocked'='blocked',reason:string|null=agent.reason,advice:TrendReviewRunReceipt['advice']=null,modelClaims:TrendReviewRunReceipt['modelClaims']=null;
  if(agent.state==='candidate'){
    if(agent.output===null||typeof agent.output!=='object'||Array.isArray(agent.output)||agent.output['reportId']!==archived.reportId)reason='REPORT_BINDING_MISMATCH';
    else if(mechanismSummaries.size===0)reason='NO_REVIEW_EVIDENCE';
    else{
      const output=Output.safeParse(agent.output);
      if(!output.success)reason='AGENT_OUTPUT_INVALID';
      else{state='advisory';reason=null;advice={limitations:output.data.limitations,advice:output.data.advice};modelClaims={mechanismsReviewed:output.data.mechanismsReviewed,selectedEvidenceRows:output.data.selectedEvidenceRows};}
    }
  }
  const receipt=TrendReviewRunReceiptSchema.safeParse({
    schema:'camery.trend-review-run/v1',...scope,role,state,reason,
    report:{reportId:archived.reportId,reportDigest:archived.reportDigest,evidenceHash:report.analysis.evidenceHash,configHash:report.analysis.configHash,asOf:report.analysis.asOf,sourceKind:report.source.kind,capturedSourceState:report.kind==='native_trend_differentiation'?report.sourceState:report.candidateState,objectId:report.source.selector.objectId,objectVersion:report.source.selector.objectVersion,candidateId:report.kind==='candidate_trend_differentiation'?report.source.candidate.candidateId:null},
    agent:{pin, state:agent.state,reason:agent.reason,steps:agent.steps,charged:{...agent.charged},usageUnknown:agent.usageUnknown},
    observations:{mechanismIndexes:[...observedMechanisms].sort((left,right)=>left-right),matches:report.results.map((entry,index)=>({mechanismIndex:index,total:entry.matches.length,shown:observed[index]!.matches.size,unshown:entry.matches.length-observed[index]!.matches.size})),sourcePositions:report.results.map((entry,index)=>({mechanismIndex:index,total:entry.sourcePositions.length,shown:observed[index]!.positions.size,unshown:entry.sourcePositions.length-observed[index]!.positions.size})),fullEvidenceReviewed:false},
    advice,modelClaims,humanDecision:'pending',settlement:'held',
  });
  if(!receipt.success)failed('run receipt projection');return receipt.data;
}
