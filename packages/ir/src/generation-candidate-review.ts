import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {GenerationScopeSchema} from './integration-generation.js';
import {WorkbenchDraftKeySchema as Key,WorkbenchDraftHashSchema as Hash,WorkbenchDraftRevisionSchema as Revision} from './workbench-author-types.js';

export const GENERATION_REVIEW_COMMAND_BYTES=16384,GENERATION_REVIEW_RESULT_BYTES=24576;
export const GenerationReviewDecisionSchema=z.enum(['accepted','rejected','retake','needs_patch']);
export const GenerationReviewReasonSchema=z.enum(['composition','identity','continuity','reference_mismatch','artifacts','specification','visual_purpose','other']);
export const GenerationReviewNextSchema=z.enum(['none','revise_prompt','replace_reference','new_generation','repair_image']);
const Text=(maximum:number)=>z.string().max(maximum).refine(value=>value.isWellFormed()&&!value.includes('\0'));
export const GenerationReviewReadSchema=z.strictObject({generationId:StableId,candidateId:StableId,archiveDigest:Hash});
export const GenerationCandidateReviewCommandSchema=GenerationReviewReadSchema.extend({expectedRevision:Revision.nullable(),decision:GenerationReviewDecisionSchema,reasons:z.array(GenerationReviewReasonSchema).max(8).refine(values=>new Set(values).size===values.length),note:Text(2000),issues:z.array(z.strictObject({x:z.number().finite().min(0).max(1),y:z.number().finite().min(0).max(1),note:Text(200).refine(value=>value.trim().length>0)})).max(8),nextAction:GenerationReviewNextSchema}).superRefine((value,context)=>{
  if(value.decision!=='accepted'&&!value.reasons.length||value.decision==='accepted'&&(value.reasons.length>0||value.issues.length>0||value.nextAction!=='none')||value.decision==='needs_patch'&&value.nextAction!=='repair_image'||value.decision==='retake'&&!['revise_prompt','replace_reference','new_generation'].includes(value.nextAction)||value.decision==='rejected'&&value.nextAction!=='none'||value.reasons.includes('other')&&!value.note.trim())context.addIssue({code:'custom',message:'Explicit image review decision, reason and next step required'});
});
export type GenerationCandidateReviewCommand=z.infer<typeof GenerationCandidateReviewCommandSchema>;
export const GenerationCandidateReviewSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,requestKey:Key,command:GenerationCandidateReviewCommandSchema,commandDigest:Hash,manifestDigest:Hash,revision:Revision,recordedAt:z.iso.datetime({precision:3}),meaning:z.literal('private_generation_image_review_only'),digest:Hash});
export const GenerationReviewSummarySchema=z.strictObject({generationId:StableId,candidateId:StableId,archiveDigest:Hash,revision:Revision,digest:Hash,decision:GenerationReviewDecisionSchema,reasons:z.array(GenerationReviewReasonSchema).max(8),nextAction:GenerationReviewNextSchema,issueCount:z.int().min(0).max(8)});
export const GenerationReviewPinSchema=z.strictObject({revision:Revision,digest:Hash});
export const GenerationReviewLookupSchema=z.strictObject({key:Key,expectedDigest:Hash});
export const GenerationReviewReadResultSchema=z.discriminatedUnion('state',[z.strictObject({state:z.literal('reviewed'),review:GenerationCandidateReviewSchema}),z.strictObject({state:z.literal('unreviewed'),scope:GenerationScopeSchema,generationId:StableId,candidateId:StableId,archiveDigest:Hash})]);
export const GenerationReviewReceiptResultSchema=z.discriminatedUnion('state',[z.strictObject({state:z.literal('confirmed'),review:GenerationCandidateReviewSchema}),z.strictObject({state:z.literal('unresolved'),scope:GenerationScopeSchema,key:Key,commandDigest:Hash})]);
export type GenerationCandidateReview=z.infer<typeof GenerationCandidateReviewSchema>;
export type GenerationReviewSummary=z.infer<typeof GenerationReviewSummarySchema>;
export function generationReviewSummary(value:GenerationCandidateReview):GenerationReviewSummary{return {generationId:value.command.generationId,candidateId:value.command.candidateId,archiveDigest:value.command.archiveDigest,revision:value.revision,digest:value.digest,decision:value.command.decision,reasons:value.command.reasons,nextAction:value.command.nextAction,issueCount:value.command.issues.length};}
