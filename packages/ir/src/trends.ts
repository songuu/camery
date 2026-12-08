import {z} from 'zod';
import {IntakeIdSchema,TrendRankSchema,TrendSignalInputSchema} from './trend-intake.js';

const timestamp=z.iso.datetime({offset:true}).max(64).refine(value=>Number.isFinite(Date.parse(value)));
const label=z.string().min(1).max(200).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const TrendDateSchema=z.string().regex(/^\d{4}-\d{2}-\d{2}$(?![\s\S])/).refine(value=>{
  const date=new Date(`${value}T00:00:00.000Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
});
export const TrendDigestConfigSchema=z.strictObject({
  version:IntakeIdSchema,
  timeZone:z.string().min(1).max(100).refine(value=>{try{new Intl.DateTimeFormat('en',{timeZone:value}).format(0);return true;}catch{return false;}}),
  hour:z.number().int().min(0).max(23).default(8),minute:z.number().int().min(0).max(59).default(0),
  maxPerGroup:z.number().int().min(1).max(100).default(20),
  staleAfterDays:z.number().int().min(1).max(365).default(30),
  inactiveAfterDays:z.number().int().min(1).max(365).default(2),
  collectors:z.array(z.strictObject({collectorId:IntakeIdSchema,label,enabledAt:timestamp,platforms:z.array(IntakeIdSchema).max(128).refine(values=>new Set(values).size===values.length)})).max(128),
}).refine(value=>new Set(value.collectors.map(collector=>collector.collectorId)).size===value.collectors.length,{message:'Collector registrations must be unique'});
export type TrendDigestConfig=z.infer<typeof TrendDigestConfigSchema>;

const count=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const TrendDigestItemSchema=z.strictObject({
  signalId:z.string().regex(/^signal_[a-f0-9]{64}$(?![\s\S])/),itemId:z.string().regex(/^item_[a-f0-9]{64}$(?![\s\S])/),
  collectorId:IntakeIdSchema,receivedAt:timestamp,sourceAt:timestamp,
  record:TrendSignalInputSchema.safeExtend({canonicalUrl:z.string().min(1).max(4096)}),
  momentum:z.strictObject({rankPositionChange:z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),baselineCollectedAt:timestamp,currentCollectedAt:timestamp}).nullable(),
});
export const TrendDigestSchema=z.strictObject({
  schema:z.literal('camery.trend-digest/v1'),digestId:IntakeIdSchema,tenantId:IntakeIdSchema,date:TrendDateSchema,
  configVersion:IntakeIdSchema,configHash:hash,generatedAt:timestamp,windowStart:timestamp,windowEnd:timestamp,
  groups:z.array(z.strictObject({platform:IntakeIdSchema,list:TrendRankSchema.shape.list.nullable(),period:TrendRankSchema.shape.period.nullable(),scope:TrendRankSchema.shape.scope.nullable(),items:z.array(TrendDigestItemSchema).max(100)})),
  notices:z.array(z.strictObject({code:z.enum(['NO_REGISTERED_COLLECTORS','NO_NEW_DATA','NO_HISTORY','ALL_DATA_STALE','INSUFFICIENT_SEVEN_DAY_HISTORY','COLLECTOR_INACTIVE','COLLECTOR_REJECTIONS','GROUP_TRUNCATED']),severity:z.enum(['info','warning']),collectorId:IntakeIdSchema.nullable(),message:z.string().min(1).max(500)})),
  collectors:z.array(z.strictObject({collectorId:IntakeIdSchema,label,enabledAt:timestamp,platforms:z.array(IntakeIdSchema).max(128),lastBatchAt:timestamp.nullable(),lastCollectedAt:timestamp.nullable(),counts:z.strictObject({accepted:count,duplicate:count,rejected:count}),rejectionRate:z.number().min(0).max(1).nullable(),inactive:z.boolean()})).max(128),
  coverage:z.strictObject({historyStart:timestamp.nullable(),historyEnd:timestamp.nullable(),sevenDayHistoryAvailable:z.boolean(),observationsConsidered:count,freshItems:count,staleItems:count,newObservations:count,receivedBatches:count}),
}).refine(value=>Date.parse(value.windowStart)<Date.parse(value.windowEnd),{message:'Digest window must be nonempty'});
export type TrendDigest=z.infer<typeof TrendDigestSchema>;
