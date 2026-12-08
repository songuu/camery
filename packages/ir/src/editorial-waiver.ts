import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {SharedCandidateValueReferenceSchema} from './shared-candidates';
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),phase=z.enum(['story','continuity','production']),cycle=z.union([z.literal(1),z.literal(2)]);
const text=z.string().min(1).max(2000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const EditorialWaiverTargetSchema=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('free')}),z.strictObject({kind:z.literal('model'),phase,index:z.number().int().min(0).max(8191)})]);
export const EditorialWaiverContextQuerySchema=z.strictObject({kind:z.literal('quality'),runId:IntakeIdSchema,expectedReportDigest:hash,section:z.enum(['structural','configured','unknown_roles','findings']),cycle,phase:phase.optional(),batchIndex:z.number().int().min(0).max(8191).optional(),findingId:IntakeIdSchema})
  .refine(value=>value.section==='findings'?value.phase!==undefined&&value.batchIndex!==undefined:value.phase===undefined&&value.batchIndex===undefined,{message:'Human reasons must address an actual stored finding target'});
export type EditorialWaiverContextQuery=z.infer<typeof EditorialWaiverContextQuerySchema>;
export const EditorialWaiverContextSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,kind:z.literal('quality'),runId:IntakeIdSchema,runDigest:hash,reportDigest:hash,sourceDigest:hash,stateDigest:hash,cycle,target:EditorialWaiverTargetSchema,resultDigest:hash,findingId:IntakeIdSchema,code:z.string().min(1).max(128),problem:z.string().min(1).max(8000),waivable:z.boolean(),record:SharedCandidateValueReferenceSchema,canRecord:z.boolean(),reason:z.enum(['available','writes_disabled','role_read_only','writer_not_configured','not_waivable','source_changed','closed_cycle'])});
export type EditorialWaiverContext=z.infer<typeof EditorialWaiverContextSchema>;
/** Identity is the existing run/cycle/finding plus original target/result, actor and reason; no unrelated new operation ID. */
export const EditorialWaiveCommandSchema=z.strictObject({kind:z.literal('quality'),runId:IntakeIdSchema,cycle,target:EditorialWaiverTargetSchema,resultDigest:hash,finding:z.strictObject({id:IntakeIdSchema,reason:text})});
export type EditorialWaiveCommand=z.infer<typeof EditorialWaiveCommandSchema>;
export const EditorialSavedWaiverSchema=z.strictObject({version:z.literal(1),key:z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,runId:IntakeIdSchema}),cycle,target:EditorialWaiverTargetSchema,resultDigest:hash,runDigest:hash,sourceDigest:hash,findingId:IntakeIdSchema,reason:text,actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),digest:hash});
export const EditorialWaiveReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,kind:z.literal('quality'),runId:IntakeIdSchema,record:EditorialSavedWaiverSchema,sourceStatus:z.literal('historical_integrity'),advancesStage:z.literal(false)})
  .refine(value=>value.record.key.tenantId===value.tenantId&&value.record.key.projectId===value.projectKey&&value.record.key.runId===value.runId,{message:'Human reason receipt must retain its original scope'});
export type EditorialWaiveReceipt=z.infer<typeof EditorialWaiveReceiptSchema>;
