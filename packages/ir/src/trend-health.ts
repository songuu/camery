import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {TrendDigestSchema} from './trends';

export const TREND_HEALTH_SNAPSHOT_BYTES=4194304;
export const TREND_HEALTH_PAGE_BYTES=524288;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),Cursor=z.string().min(1).max(4096);
const time=z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value);
export const TrendHealthQuerySchema=z.strictObject({configVersion:IntakeIdSchema,expectedConfigHash:Hash,asOf:time.optional(),expectedSnapshotDigest:Hash.optional(),cursor:Cursor.optional()}).refine(value=>(value.asOf===undefined)===(value.expectedSnapshotDigest===undefined)&&(value.cursor===undefined||value.asOf!==undefined));
export type TrendHealthQuery=z.infer<typeof TrendHealthQuerySchema>;
export const TrendHealthFreshnessSchema=z.strictObject({asOf:time,windowStart:time,staleBefore:time,staleAfterDays:count.min(1).max(365),sourceAtPolicy:z.literal('publishedAt_or_collectedAt'),latestPolicy:z.literal('latest_collection_per_group_item'),state:z.enum(['no_collectors','no_history','fresh_sources','all_expired','future_sources','mixed_ineligible']),observationsConsidered:count.max(20000),newObservations:count.max(20000),receivedObservations:count.max(20000),delayedReceivedObservations:count.max(20000),itemsConsidered:count.max(20000),freshItems:count.max(20000),expiredItems:count.max(20000),futureItems:count.max(20000)}).refine(value=>{
  if(Date.parse(value.asOf)-Date.parse(value.windowStart)!==86400000||Date.parse(value.asOf)-Date.parse(value.staleBefore)!==value.staleAfterDays*86400000||value.newObservations>value.observationsConsidered||value.receivedObservations>value.observationsConsidered||value.delayedReceivedObservations>value.receivedObservations||value.newObservations+value.delayedReceivedObservations>value.observationsConsidered||value.itemsConsidered>value.observationsConsidered||value.freshItems+value.expiredItems+value.futureItems!==value.itemsConsidered)return false;
  if(value.state==='no_collectors'||value.state==='no_history')return value.observationsConsidered===0&&value.itemsConsidered===0;
  if(value.itemsConsidered===0)return false;
  return value.state==='fresh_sources'?value.freshItems>0:value.state==='all_expired'?value.expiredItems===value.itemsConsidered:value.state==='future_sources'?value.futureItems===value.itemsConsidered:value.freshItems===0&&value.expiredItems>0&&value.futureItems>0;
});
export type TrendHealthFreshness=z.infer<typeof TrendHealthFreshnessSchema>;
const Collector=TrendDigestSchema.shape.collectors.element;
const Notice=TrendDigestSchema.shape.notices.element.refine(value=>value.collectorId!==null&&['COLLECTOR_INACTIVE','COLLECTOR_REJECTIONS'].includes(value.code));
function collectorValid(row:z.infer<typeof Collector>,notes:readonly z.infer<typeof Notice>[]){
  const total=row.counts.accepted+row.counts.duplicate+row.counts.rejected,codes=notes.map(note=>note.code);
  return Number.isSafeInteger(total)&&row.rejectionRate===(total?row.counts.rejected/total:null)&&new Set(codes).size===codes.length&&notes.every(note=>note.collectorId===row.collectorId)
    &&codes.includes('COLLECTOR_INACTIVE')===row.inactive&&codes.includes('COLLECTOR_REJECTIONS')===(row.counts.rejected>0);
}
function collectorTimeValid(row:z.infer<typeof Collector>,asOf:string,days:number){const end=Date.parse(asOf);return (row.lastBatchAt===null||Date.parse(row.lastBatchAt)<end)&&(row.lastCollectedAt===null||Date.parse(row.lastCollectedAt)<end)&&row.inactive===(end-Math.max(Date.parse(row.lastBatchAt??row.enabledAt),Date.parse(row.enabledAt))>=days*86400000);}
function freshnessMatches(value:TrendHealthFreshness,asOf:string,start:string,observations:number,registered:number){return value.asOf===asOf&&value.windowStart===start&&value.observationsConsidered===observations&&((registered===0)===(value.state==='no_collectors'));}
export const TrendHealthSnapshotSchema=z.strictObject({tenantId:IntakeIdSchema,configVersion:IntakeIdSchema,configHash:Hash,timeZone:z.string().min(1).max(100),scheduleEnabled:z.boolean(),asOf:time,windowStart:time,inactiveAfterDays:count.min(1).max(365),observationCount:count.max(20000),freshness:TrendHealthFreshnessSchema,collectors:z.array(Collector).max(128),notices:z.array(Notice).max(256)}).refine(value=>{
  if(Date.parse(value.asOf)-Date.parse(value.windowStart)!==86400000||new Set(value.collectors.map(row=>row.collectorId)).size!==value.collectors.length||!freshnessMatches(value.freshness,value.asOf,value.windowStart,value.observationCount,value.collectors.length))return false;
  const keys=new Set<string>();
  return value.notices.every(note=>{const key=note.collectorId+':'+note.code;if(keys.has(key))return false;keys.add(key);return value.collectors.some(row=>row.collectorId===note.collectorId);})&&value.collectors.every(row=>collectorValid(row,value.notices.filter(note=>note.collectorId===row.collectorId))&&collectorTimeValid(row,value.asOf,value.inactiveAfterDays));
});
export type TrendHealthSnapshot=z.infer<typeof TrendHealthSnapshotSchema>;
const Item=Collector.extend({notices:z.array(Notice).max(2)}).refine(value=>collectorValid(value,value.notices));
export const TrendHealthPageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,configVersion:IntakeIdSchema,configHash:Hash,timeZone:z.string().min(1).max(100),scheduleEnabled:z.boolean(),asOf:time,windowStart:time,inactiveAfterDays:count.min(1).max(365),snapshotDigest:Hash,freshness:TrendHealthFreshnessSchema,summary:z.strictObject({registered:count.max(128),inactive:count.max(128),rejecting:count.max(128),neverPushed:count.max(128),observationsConsidered:count.max(20000)}),offset:count.max(128),items:z.array(Item).max(20),nextCursor:Cursor.nullable(),scope:z.literal('tenant_shared_health'),sourceStatus:z.literal('stored_intake_health_snapshot'),observation:z.literal('snapshot_at_read'),readOnly:z.literal(true),schedulerStatus:z.literal('not_loaded'),upstreamStatus:z.literal('not_checked'),responseDigest:Hash}).refine(value=>Date.parse(value.asOf)-Date.parse(value.windowStart)===86400000&&freshnessMatches(value.freshness,value.asOf,value.windowStart,value.summary.observationsConsidered,value.summary.registered)&&value.items.every(row=>collectorTimeValid(row,value.asOf,value.inactiveAfterDays))&&value.summary.inactive<=value.summary.registered&&value.summary.rejecting<=value.summary.registered&&value.summary.neverPushed<=value.summary.registered&&value.offset+value.items.length<=value.summary.registered&&new Set(value.items.map(row=>row.collectorId)).size===value.items.length&&(value.nextCursor!==null?value.items.length===20&&value.offset+value.items.length<value.summary.registered:value.offset+value.items.length===value.summary.registered));
export type TrendHealthPage=z.infer<typeof TrendHealthPageSchema>;
export const TrendHealthCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),readOnly:z.literal(true),scope:z.literal('tenant_shared_health')});
