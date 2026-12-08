import type {TrendDigest,TrendDigestConfig} from '@camery/ir/trends';
import type {TrendDifferentiationResult,TrendDifferentiationSegment} from './differentiation.js';

export const TREND_SOURCE_LIMIT=20_000;
export const TREND_SOURCE_BYTES=33_554_432;
export type DigestPublication={kind:'published'|'replayed';digest:TrendDigest}|{kind:'disabled'};
export interface TrendInboxCursor{generatedAt:string;digestId:string}
export interface TrendInboxEntry{digestId:string;date:string;configVersion:string;generatedAt:string;readAt:string|null}
export interface TrendInboxPage{items:TrendInboxEntry[];nextCursor:TrendInboxCursor|null}
export interface TrendDifferentiationBatch{
  tenantId:string;configVersion:string;configHash:string;asOf:string;windowStart:string;evidenceHash:string;
  coverage:{observationCount:number;collectorIds:string[];platforms:string[]};results:TrendDifferentiationResult[];
}
/** Internal host port: authentication and transport mounting are separate integrations. */
export interface TrendDigestStore{
  startSchedule(tenantId:string,config:TrendDigestConfig,firstDate:string,createdAt:string):Promise<void>;
  stopSchedule(tenantId:string,configVersion:string):Promise<void>;
  isScheduleEnabled(tenantId:string,configVersion:string,configHash:string):Promise<boolean>;
  publish(tenantId:string,config:TrendDigestConfig,date:string,generatedAt:string):Promise<DigestPublication>;
  readDigest(tenantId:string,digestId:string):Promise<TrendDigest|null>;
  readInbox(tenantId:string,limit?:number,cursor?:TrendInboxCursor):Promise<TrendInboxPage>;
  markRead(tenantId:string,digestId:string,at:string):Promise<void>;
  differentiate(tenantId:string,configVersion:string,segment:TrendDifferentiationSegment,asOf:string,minDistinctItems?:number):Promise<TrendDifferentiationResult>;
  differentiateBatch(tenantId:string,configVersion:string,segments:readonly TrendDifferentiationSegment[],asOf:string,minDistinctItems?:number):Promise<TrendDifferentiationBatch>;
}
export class TrendsError extends Error{
  override readonly name='TrendsError';
  constructor(readonly code:'INVALID_INPUT'|'NOT_FOUND'|'RUN_NOT_COMPLETE'|'SOURCE_CHANGED'|'CONFIG_CONFLICT'|'SCHEDULE_NOT_FOUND'|'SOURCE_LIMIT'|'STORAGE_FAILED',readonly operation:string){super(`Trends ${operation} failed (${code})`);}
}
