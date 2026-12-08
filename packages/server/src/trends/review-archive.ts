import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {Name} from '@camery/agents';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewReportSchema} from '@camery/ir/trend-review';
import type {TrendReviewReport} from '@camery/ir/trend-review';
import {TrendsError} from './contracts.js';
import {trendDigest,trendSnapshot,trendInstant} from './data.js';
import {trendTransaction} from './transaction.js';

export interface TrendReviewScope{tenantId:string;projectId:string;taskId:string;subjectId:string}
export interface ArchivedTrendReview{reportId:string;requestDigest:string;reportDigest:string;createdAt:string;replayed:boolean;report:TrendReviewReport}
export interface TrendReviewArchive{
  find(scope:TrendReviewScope,operationKey:string,requestDigest:string):Promise<ArchivedTrendReview|null>;
  save(scope:TrendReviewScope,operationKey:string,requestDigest:string,report:TrendReviewReport,createdAt:string):Promise<ArchivedTrendReview>;
  read(scope:TrendReviewScope,reportId:string):Promise<ArchivedTrendReview|null>;
}
/** The same captured-state labels are used by tools and workflow journal receipts. */
export function archivedTrendReviewMetadata(value:ArchivedTrendReview){const report=value.report;return {reportId:value.reportId,reportDigest:value.reportDigest,objectId:report.source.selector.objectId,candidateId:report.source.kind==='candidate_preview'?report.source.candidate.candidateId:null,sourceKind:report.source.kind,capturedSourceState:report.kind==='native_trend_differentiation'?report.sourceState:report.candidateState,createdAt:value.createdAt,asOf:report.analysis.asOf,humanDecision:report.humanDecision};}
const Scope=z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,taskId:Name,subjectId:IntakeIdSchema}),hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),id=z.string().regex(/^review_[a-f0-9]{64}$(?![\s\S])/);
function capture<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{const parsed=schema.safeParse(trendSnapshot(input));if(!parsed.success)throw new TrendsError('INVALID_INPUT','review archive command');return parsed.data;}
type Row={report_id:string;operation_key:string;request_digest:string;report_digest:string;record_digest:string;record:unknown;created_at:string};
const fields=`report_id,operation_key,request_digest,report_digest,record_digest,record,pg_catalog.to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;
export const trendReviewReportId=(scope:TrendReviewScope,operationKey:string)=>`review_${trendDigest({scope,operationKey})}`;
function recordDigest(scope:TrendReviewScope,reportId:string,requestDigest:string,reportDigest:string,createdAt:string){return trendDigest({scope,reportId,requestDigest,reportDigest,createdAt});}
function decode(scope:TrendReviewScope,row:Row,replayed:boolean):ArchivedTrendReview{
  const parsed=TrendReviewReportSchema.safeParse(trendSnapshot(row.record));
  if(!parsed.success||parsed.data.source.projectKey!==scope.projectId||!hash.safeParse(row.request_digest).success||!hash.safeParse(row.report_digest).success||trendReviewReportId(scope,row.operation_key)!==row.report_id||trendDigest(parsed.data)!==row.report_digest||recordDigest(scope,row.report_id,row.request_digest,row.report_digest,trendInstant(row.created_at))!==row.record_digest)throw new TrendsError('STORAGE_FAILED','archived review binding');
  return {reportId:row.report_id,requestDigest:row.request_digest,reportDigest:row.report_digest,createdAt:trendInstant(row.created_at),replayed,report:parsed.data};
}
async function byKey(client:PoolClient,scope:TrendReviewScope,operationKey:string){const rows=await client.query<Row>(`SELECT ${fields} FROM camery_trends.review_reports WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3 AND subject_id=$4 AND operation_key=$5`,[scope.tenantId,scope.projectId,scope.taskId,scope.subjectId,operationKey]);return rows.rows[0]??null;}

/** No transaction is held while native/trend analysis runs: short optimistic publication avoids pool starvation. */
export class PostgresTrendReviewArchive implements TrendReviewArchive{
  constructor(private readonly pool:Pool){}
  async find(input:TrendReviewScope,key:string,request:string):Promise<ArchivedTrendReview|null>{
    const scope=capture(Scope,input),operationKey=capture(Name,key),requestDigest=capture(hash,request);
    return trendTransaction(this.pool,'find review operation',true,null,async client=>{const row=await byKey(client,scope,operationKey);if(!row)return null;if(row.request_digest!==requestDigest)throw new TrendsError('CONFIG_CONFLICT','review operation identity');return decode(scope,row,true);});
  }
  async save(input:TrendReviewScope,key:string,request:string,value:TrendReviewReport,createdAt:string):Promise<ArchivedTrendReview>{
    const scope=capture(Scope,input),operationKey=capture(Name,key),requestDigest=capture(hash,request),report=capture(TrendReviewReportSchema,value),at=trendInstant(createdAt),reportId=trendReviewReportId(scope,operationKey),reportDigest=trendDigest(report);
    if(report.source.projectKey!==scope.projectId)throw new TrendsError('STORAGE_FAILED','review project binding');
    return trendTransaction(this.pool,'archive trend review',false,null,async client=>{
      const saved=await client.query('INSERT INTO camery_trends.review_reports(tenant_id,project_id,task_id,subject_id,report_id,operation_key,request_digest,report_digest,record_digest,record,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::timestamptz) ON CONFLICT (tenant_id,project_id,task_id,subject_id,operation_key) DO NOTHING RETURNING report_id',[scope.tenantId,scope.projectId,scope.taskId,scope.subjectId,reportId,operationKey,requestDigest,reportDigest,recordDigest(scope,reportId,requestDigest,reportDigest,at),JSON.stringify(report),at]);
      const row=await byKey(client,scope,operationKey);if(!row)throw new TrendsError('STORAGE_FAILED','review publication');if(row.request_digest!==requestDigest)throw new TrendsError('CONFIG_CONFLICT','review operation identity');
      return decode(scope,row,saved.rows.length===0);
    });
  }
  async read(input:TrendReviewScope,value:string):Promise<ArchivedTrendReview|null>{
    const scope=capture(Scope,input),reportId=capture(id,value);
    return trendTransaction(this.pool,'read archived review',true,null,async client=>{const rows=await client.query<Row>(`SELECT ${fields} FROM camery_trends.review_reports WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3 AND subject_id=$4 AND report_id=$5`,[scope.tenantId,scope.projectId,scope.taskId,scope.subjectId,reportId]);return rows.rows[0]?decode(scope,rows.rows[0],true):null;});
  }
}
