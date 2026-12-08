import {z} from 'zod';
import {AnchorCastingPreparationSchema} from './anchor-casting.js';
import {AnchorCastingTaskReferenceSchema} from './anchor-casting-launch.js';

export const ANCHOR_CASTING_PROGRESS_BYTES=131_072;
const p=AnchorCastingPreparationSchema.shape,Hash=p.digest;
export const AnchorCastingImageSummarySchema=z.strictObject({mime:z.enum(['image/png','image/jpeg','image/webp']),width:z.int().positive().max(16_384),height:z.int().positive().max(16_384)});
const Status=z.enum(['not_recorded','running','waiting','completed','failed','unknown']);
const Archive=z.strictObject({evidence:z.literal('journal_archive'),digest:Hash,sha256:Hash,bytes:z.int().positive().max(67_108_864),image:AnchorCastingImageSummarySchema,specification:z.enum(['matched','mismatch']),archivedAt:z.iso.datetime({precision:3}),availability:z.literal('not_loaded')});
const Candidate=z.strictObject({id:p.candidates.element.shape.id,index:p.candidates.element.shape.index,seed:p.candidates.element.shape.seed,
  steps:z.strictObject({permit:Status,submit:Status,monitor:Status,release:Status,archive:Status}),
  submission:z.strictObject({state:z.enum(['submitted','not_submitted']),reason:z.string().min(1).max(128).nullable()}).nullable(),
  terminal:z.strictObject({state:z.enum(['remote_succeeded','remote_failed','rejected_output']),observedFiles:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),reason:z.string().min(1).max(128).nullable()}).nullable(),archive:Archive.nullable()
});
/** A task-locked journal observation. It does not claim current blob availability, provider health, fees or native adoption. */
export const AnchorCastingProgressSchema=z.strictObject({contractVersion:z.literal(1),reference:AnchorCastingTaskReferenceSchema,observedAt:z.iso.datetime({precision:3}),consistency:z.literal('task_locked_journal'),
  task:z.strictObject({id:p.tenantId,status:z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled']),fence:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),attempts:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),workflowResult:z.enum(['archived','blocked']).nullable()}),
  connection:Status,references:z.array(z.strictObject({slot:p.references.element.shape.slot,rank:p.references.element.shape.rank,status:Status})).max(8),candidates:z.array(Candidate).min(1).max(8),
  budget:z.strictObject({currentState:z.literal('not_loaded')}),adoption:z.literal('not_loaded'),digest:Hash
}).superRefine((value,ctx)=>{
  if(new Set(value.candidates.map(row=>row.id)).size!==value.candidates.length||value.candidates.some((row,index)=>row.index!==index)||new Set(value.references.map(row=>row.slot)).size!==value.references.length||value.references.some((row,index)=>row.rank!==index))ctx.addIssue({code:'custom',message:'Complete original candidate and reference order'});
  if((value.task.status==='succeeded')!==(value.task.workflowResult!==null)||value.candidates.some(row=>(row.steps.submit==='completed')!==(row.submission!==null)||(row.steps.monitor==='completed')!==(row.terminal!==null)||(row.steps.archive==='completed')!==(row.archive!==null)))ctx.addIssue({code:'custom',message:'Recorded outputs must match their actual completed journal steps'});
});
export type AnchorCastingProgress=z.infer<typeof AnchorCastingProgressSchema>;
