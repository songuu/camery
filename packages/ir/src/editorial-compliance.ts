import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {SharedCandidateValueReferenceSchema} from './shared-candidates';

export const EDITORIAL_COMPLIANCE_COMMAND_BYTES=33554432;
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(65536);
const text=(max:number)=>z.string().min(1).max(max).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const EditorialComplianceTargetSchema=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('literal')}),z.strictObject({kind:z.literal('model'),index:z.number().int().min(0).max(8191)})]);
export const EditorialComplianceDispositionSchema=z.strictObject({findingId:text(512),decision:z.enum(['confirm','dismiss','needs_expert']),reason:text(1000)});
export const EditorialComplianceQuerySchema=z.strictObject({kind:z.literal('compliance'),runId:IntakeIdSchema,expectedReportDigest:hash,target:EditorialComplianceTargetSchema});
export type EditorialComplianceQuery=z.infer<typeof EditorialComplianceQuerySchema>;
const summary=z.strictObject({actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),digest:hash,resultDigest:hash,total:count,record:SharedCandidateValueReferenceSchema});
export const EditorialComplianceContextSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,kind:z.literal('compliance'),runId:IntakeIdSchema,runDigest:hash,reportDigest:hash,sourceDigest:hash,sourceCurrentness:z.enum(['current','changed']),target:EditorialComplianceTargetSchema,resultDigest:hash,total:count,findingSliceDigest:hash,recordedReview:summary.nullable(),canReview:z.boolean(),reason:z.enum(['available','writes_disabled','role_read_only','writer_not_configured','source_changed','already_reviewed']),legalClearance:z.literal(false),advancesStage:z.literal(false)})
  .refine(value=>value.canReview===(value.reason==='available')&&(!value.canReview||value.sourceCurrentness==='current'&&value.recordedReview===null)&&(!value.recordedReview||value.recordedReview.resultDigest===value.resultDigest&&value.recordedReview.total===value.total),{message:'Advisory review context must retain its actual target and immutable prior record'});
export type EditorialComplianceContext=z.infer<typeof EditorialComplianceContextSchema>;
export const EditorialComplianceCommandSchema=z.strictObject({kind:z.literal('compliance'),runId:IntakeIdSchema,target:EditorialComplianceTargetSchema,resultDigest:hash,dispositions:z.array(EditorialComplianceDispositionSchema).max(65536)})
  .refine(value=>new Set(value.dispositions.map(item=>item.findingId)).size===value.dispositions.length,{message:'Each actual finding needs exactly one disposition'});
export type EditorialComplianceCommand=z.infer<typeof EditorialComplianceCommandSchema>;
/** Original stored audit record; actorId identifies its author, not the current reader. */
export const EditorialComplianceStoredReviewSchema=z.strictObject({version:z.literal(1),kind:z.literal('advisory_human_review'),key:z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,runId:IntakeIdSchema}),runDigest:hash,target:EditorialComplianceTargetSchema,resultDigest:hash,dispositions:z.array(EditorialComplianceDispositionSchema).max(65536),actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),digest:hash})
  .refine(value=>new Set(value.dispositions.map(item=>item.findingId)).size===value.dispositions.length,{message:'Stored dispositions must preserve unique actual finding identifiers'});
export type EditorialComplianceStoredReview=z.infer<typeof EditorialComplianceStoredReviewSchema>;
export const EditorialComplianceReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,kind:z.literal('compliance'),runId:IntakeIdSchema,runDigest:hash,target:EditorialComplianceTargetSchema,resultDigest:hash,total:count,actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),digest:hash,decisionDigest:hash,record:SharedCandidateValueReferenceSchema,sourceStatus:z.literal('historical_integrity'),legalClearance:z.literal(false),mediaQualityVerified:z.literal(false),advancesStage:z.literal(false)});
export type EditorialComplianceReceipt=z.infer<typeof EditorialComplianceReceiptSchema>;
