import {z} from 'zod';
import {StableId} from './schema';
import {IntakeIdSchema} from './trend-intake.js';
import {TrendReviewReportSchema} from './trend-review';
import {NativeTrendSelectorSchema} from './native-trend-source';

const stable=StableId.refine(value=>value.length===26),hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),reportId=z.string().regex(/^review_[a-f0-9]{64}$(?![\s\S])/);
const time=z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value);
const count=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),positive=count.min(1);
// oxlint-disable-next-line eslint/no-control-regex -- Exported task names keep the existing runtime printable-name boundary.
const task=z.string().min(1).max(200).refine(value=>value.trim()===value&&value.isWellFormed()&&!/[\u0000-\u001f\u007f]/.test(value));
export const TrendReviewExportSchema=z.strictObject({schema:z.literal('camery.trend-review-export/v1'),tenantId:IntakeIdSchema,projectId:IntakeIdSchema,taskId:task,subjectId:IntakeIdSchema,reportId,requestDigest:hash,reportDigest:hash,createdAt:time,report:TrendReviewReportSchema}).refine(value=>value.projectId===value.report.source.projectKey,{message:'Archive project must match the reported native source'});
export type TrendReviewExport=z.infer<typeof TrendReviewExportSchema>;
export const TrendReviewReadingNotesSchema=z.strictObject({
  schema:z.literal('camery.trend-review-reading-notes/v1'),status:z.literal('local_notes'),humanDecision:z.literal('pending'),draftedAt:time,
  source:z.strictObject({reportId:reportId.nullable(),reportDigest:hash.nullable(),tenantId:IntakeIdSchema.nullable(),projectId:stable,packageId:stable,evidenceHash:hash,configHash:hash,asOf:time,minDistinctItems:positive.max(100),projectKey:IntakeIdSchema,objectId:stable,objectVersion:positive,field:NativeTrendSelectorSchema.shape.field,range:z.strictObject({start:count,end:positive}).refine(value=>value.start<value.end&&value.end-value.start<=10_000),sourceKind:z.enum(['native_head','candidate_preview']),candidateId:stable.nullable(),candidateProof:hash.nullable()}),
  notes:z.array(z.strictObject({mechanismIndex:count.max(15),mechanism:z.string().min(1).max(500).refine(value=>value.isWellFormed()&&!value.includes('\0')),body:z.string().max(4000).refine(value=>value.isWellFormed()&&!value.includes('\0')),viewing:z.strictObject({matchesShown:count,matchTotal:count,positionsShown:count,positionTotal:count})})).max(16),
}).superRefine((value,context)=>{
  if(new Set(value.notes.map(note=>note.mechanismIndex)).size!==value.notes.length)context.addIssue({code:'custom',path:['notes'],message:'Each mechanism can have only one local note'});
  if((value.source.reportId===null)!==(value.source.reportDigest===null))context.addIssue({code:'custom',path:['source'],message:'Archive identity is either complete or unknown'});
  if((value.source.sourceKind==='candidate_preview')!==(value.source.candidateId!==null))context.addIssue({code:'custom',path:['source'],message:'Candidate notes require the candidate identity'});
  if((value.source.sourceKind==='candidate_preview')!==(value.source.candidateProof!==null))context.addIssue({code:'custom',path:['source'],message:'Candidate notes require the original candidate proof'});
  for(const [index,note] of value.notes.entries())if(note.viewing.matchesShown>note.viewing.matchTotal||note.viewing.positionsShown>note.viewing.positionTotal)context.addIssue({code:'custom',path:['notes',index,'viewing'],message:'Displayed evidence cannot exceed the complete report count'});
});
export type TrendReviewReadingNotes=z.infer<typeof TrendReviewReadingNotesSchema>;
