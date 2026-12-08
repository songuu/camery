import {z} from 'zod';
import {AppearanceRecognitionTaskReferenceSchema} from '@camery/ir/appearance-recognition-run';
import {AppearanceRecognitionReviewCommandSchema,AppearanceRecognitionReviewPlanSchema,AppearanceRecognitionReviewReceiptSchema,compileAppearanceRecognitionReview,AppearanceRecognitionReviewError,type AppearanceRecognitionReviewCommand} from '@camery/ir/appearance-recognition-review';
import type {AppearanceRecognizedCandidate} from '@camery/script/appearance/node';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import type {AppearanceRecognitionRecord} from './appearance-recognition-record.js';
import {captureAppearanceRecognitionResult} from './appearance-recognition-result.js';

// The complete command and compiled descriptions both remain present, plus explicit scene IDs and receipt metadata.
export const APPEARANCE_REVIEW_RECORD_BYTES=1_310_720;
const ref=AppearanceRecognitionTaskReferenceSchema.shape;
export const AppearanceReviewKeySchema=z.strictObject({reference:AppearanceRecognitionTaskReferenceSchema,reviewId:ref.runId});
export type AppearanceReviewKey=z.infer<typeof AppearanceReviewKeySchema>;
const ReviewBody=z.strictObject({contractVersion:z.literal(1),command:AppearanceRecognitionReviewCommandSchema,plan:AppearanceRecognitionReviewPlanSchema,reviewer:AppearanceRecognitionReviewReceiptSchema.shape.reviewer,createdAt:z.iso.datetime({precision:3})});
const Review=ReviewBody.extend({digest:ref.runDigest}),RecordSchema=z.strictObject({review:Review,receipt:AppearanceRecognitionReviewReceiptSchema,recordDigest:ref.runDigest});
export type AppearanceReviewRecord=z.infer<typeof RecordSchema>;
export const appearanceReviewDigest=(input:unknown)=>projectCommandDigest(input,APPEARANCE_REVIEW_RECORD_BYTES,'appearance human review original');
const same=(a:unknown,b:unknown)=>appearanceReviewDigest(a)===appearanceReviewDigest(b);
function receiptBody(review:z.infer<typeof Review>){const p=review.plan;return {contractVersion:1 as const,reviewId:p.reviewId,reference:p.reference,generatedDigest:p.generatedDigest,sourceDigest:p.sourceDigest,contextDigest:p.contextDigest,commandDigest:appearanceReviewDigest(review.command),reviewDigest:review.digest,reviewer:review.reviewer,createdAt:review.createdAt,state:p.state,counts:p.counts,nativeEffect:'not_requested' as const,mediaEffect:'not_requested' as const};}

/** Historical original content only, not proof of current source or native adoption. */
export function captureAppearanceReviewRecord(input:unknown,key:AppearanceReviewKey):AppearanceReviewRecord{
  try{
    const value=captureProjectCommand(RecordSchema,input,'stored appearance human review',APPEARANCE_REVIEW_RECORD_BYTES),{recordDigest,...body}=value,{digest,...reviewBody}=value.review,r=value.review,c=r.command,p=r.plan,{digest:receiptDigest,...receipt}=value.receipt;
    if(recordDigest!==appearanceReviewDigest(body)||digest!==appearanceReviewDigest(reviewBody)||receiptDigest!==appearanceReviewDigest(receipt)||!same(receipt,receiptBody(r))||c.reviewId!==key.reviewId||!same(c.reference,key.reference)||p.reviewId!==c.reviewId||p.generatedDigest!==c.expectedGeneratedDigest||!same(p.reference,c.reference)||r.reviewer.subjectId!==c.reference.subjectId||r.reviewer.authorId!==c.reference.authorId||p.counts.observations!==c.decisions.length||p.counts.accepted!==c.decisions.filter(row=>row.state==='accept').length||p.counts.rejected!==c.decisions.filter(row=>row.state==='reject').length||p.counts.needsWork!==c.decisions.filter(row=>row.state==='needs_work').length||p.counts.variants!==c.variants.length||p.state!==(p.counts.needsWork>0||c.coverageReview.state==='needs_work'?'needs_work':'reviewed')||!same(p.variants.map(variant=>Object.fromEntries(Object.entries(variant).filter(([key])=>key!=='sceneIds'))),c.variants)||p.variants.some(variant=>variant.sceneIds[0]!==variant.firstSceneId||variant.sceneIds.at(-1)!==variant.lastSceneId))throw new Error();
    return value;
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','appearance original human review record');}
}
/** Caller establishes actual completed task/result and current human project authority before this pure compilation. */
export function createAppearanceReviewRecord(run:AppearanceRecognitionRecord,candidate:AppearanceRecognizedCandidate,command:AppearanceRecognitionReviewCommand,createdAt:string):AppearanceReviewRecord{
  candidate=captureAppearanceRecognitionResult(run,candidate);
  if(!same(command.reference,run.receipt.reference)||candidate.digest!==command.expectedGeneratedDigest)throw new ProjectApplicationError('CONFLICT','appearance human review exact original result');
  let plan:z.infer<typeof AppearanceRecognitionReviewPlanSchema>;
  try{plan=compileAppearanceRecognitionReview(run.run.source,candidate.output,candidate.digest,command);}
  catch(problem){if(problem instanceof AppearanceRecognitionReviewError)throw new ProjectApplicationError(problem.code==='CONFLICT'?'CONFLICT':'INVALID_INPUT','appearance complete human decisions and contiguous variants');throw problem;}
  const body={contractVersion:1 as const,command,plan,reviewer:{subjectId:command.reference.subjectId,authorId:command.reference.authorId},createdAt},review={...body,digest:appearanceReviewDigest(body)},receipt=receiptBody(review),record={review,receipt:{...receipt,digest:appearanceReviewDigest(receipt)}};
  return captureAppearanceReviewRecord({...record,recordDigest:appearanceReviewDigest(record)},{reference:command.reference,reviewId:command.reviewId});
}
