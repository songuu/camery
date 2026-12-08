import {z} from 'zod';

export const TREND_SIGNAL_PROTOCOL='camery.trend-signal/v1' as const;
export const TREND_INTAKE_BATCH_LIMIT=500;
export const TREND_INTAKE_BYTES=8_388_608;
export const IntakeIdSchema=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const text=(max:number)=>z.string().max(max*2).refine(value=>value.isWellFormed()&&!value.includes('\0')&&Array.from(value).length<=max);
const required=(max:number)=>text(max).refine(value=>value.trim().length>0);
const date=z.iso.datetime({offset:true}).max(64).refine(value=>Number.isFinite(Date.parse(value)));
const reference=z.string().min(1).max(4096).refine(value=>{try{if(!value.isWellFormed()||value.includes('\0'))return false;const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password;}catch{return false;}});
export const TrendMetricSchema=z.strictObject({name:required(100),value:z.string().max(128).regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]{1,12})?$(?![\s\S])/),unit:required(100),window:required(200),kind:z.enum(['reported','collector_assessment']).default('reported')});
export const TrendRankSchema=z.strictObject({position:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),list:required(200),period:required(200),scope:required(200)});
/** Only summaries and reference metadata; no source fetch, credential or raw article body belongs to this protocol. */
export const TrendSignalInputSchema=z.strictObject({
  platform:IntakeIdSchema,externalId:required(256).nullable().optional(),url:reference,collectedAt:date,publishedAt:date.nullable().optional(),title:required(200),summary:required(500),quote:text(100).default(''),
  rank:TrendRankSchema.nullable().optional(),metrics:z.array(TrendMetricSchema).max(32).default([]),tags:z.array(required(100)).max(32).default([]),screenshots:z.array(reference).max(4).default([]),
}).superRefine((value,context)=>{const keys=value.metrics.map(metric=>JSON.stringify([metric.name,metric.unit,metric.window,metric.kind]));if(new Set(keys).size!==keys.length)context.addIssue({code:'custom',path:['metrics'],message:'Metric names and measurement bases must be unique within an observation'});});
export type TrendSignalInput=z.infer<typeof TrendSignalInputSchema>;
export const TrendIntakeEnvelopeSchema=z.strictObject({schema:z.literal(TREND_SIGNAL_PROTOCOL),collectorId:IntakeIdSchema,idempotencyKey:IntakeIdSchema,dryRun:z.boolean().default(false),items:z.array(z.unknown()).min(1).max(TREND_INTAKE_BATCH_LIMIT)});
export type TrendIntakeEnvelope=z.infer<typeof TrendIntakeEnvelopeSchema>;
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const signalId=z.string().regex(/^signal_[a-f0-9]{64}$(?![\s\S])/);
const itemId=z.string().regex(/^item_[a-f0-9]{64}$(?![\s\S])/);
export const IntakeReasonSchema=z.strictObject({path:z.string().max(1000),code:z.enum(['INVALID_FIELD','PLATFORM_NOT_ALLOWED','IDENTITY_CONFLICT']),message:z.string().min(1).max(300)});
export type IntakeReason=z.infer<typeof IntakeReasonSchema>;
const resultBase={index:z.number().int().min(0).max(TREND_INTAKE_BATCH_LIMIT-1)};
export const TrendIntakeItemResultSchema=z.discriminatedUnion('status',[
  z.strictObject({...resultBase,status:z.literal('accepted'),signalId,itemId,reasons:z.array(IntakeReasonSchema).length(0)}),
  z.strictObject({...resultBase,status:z.literal('duplicate'),signalId,itemId,reasons:z.array(IntakeReasonSchema).length(0)}),
  z.strictObject({...resultBase,status:z.literal('rejected'),signalId:z.null(),itemId:z.null(),reasons:z.array(IntakeReasonSchema).min(1).max(32)}),
]);
export type TrendIntakeItemResult=z.infer<typeof TrendIntakeItemResultSchema>;
const count=z.number().int().min(0).max(TREND_INTAKE_BATCH_LIMIT);
export const TrendIntakeReceiptSchema=z.strictObject({schema:z.literal('camery.trend-intake-receipt/v1'),tenantId:IntakeIdSchema,collectorId:IntakeIdSchema,idempotencyKey:IntakeIdSchema,requestHash:hash,receivedAt:date,dryRun:z.boolean(),replayed:z.boolean(),counts:z.strictObject({accepted:count,duplicate:count,rejected:count}),items:z.array(TrendIntakeItemResultSchema).min(1).max(TREND_INTAKE_BATCH_LIMIT)}).superRefine((value,context)=>{if(value.counts.accepted+value.counts.duplicate+value.counts.rejected!==value.items.length||value.items.some((item,index)=>item.index!==index)||(['accepted','duplicate','rejected'] as const).some(status=>value.items.filter(item=>item.status===status).length!==value.counts[status]))context.addIssue({code:'custom',message:'Complete item results and exact counts must agree'});});
export type TrendIntakeReceipt=z.infer<typeof TrendIntakeReceiptSchema>;
