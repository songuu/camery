import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {AppearanceRecognitionReviewReceiptSchema,type AppearanceRecognitionReviewReceipt} from '@camery/ir/appearance-recognition-review';
import {AppearanceNativePrepareCommandSchema} from '@camery/ir/appearance-native-prepare';
import {WorkbenchCandidateDetailSchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {ApiError} from './api.js';
import {captureAppearanceReviewPending,captureAppearanceReviewReceipt,compilePendingAppearanceReview,type AppearanceReviewPending} from './appearance-review-pending.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const APPEARANCE_NATIVE_PENDING_BYTES=5_242_880,APPEARANCE_NATIVE_PENDING_FILE_BYTES=6_291_456;
const Source=z.strictObject({review:z.unknown(),acceptedReview:AppearanceRecognitionReviewReceiptSchema}),Pending=Source.extend({schema:z.literal('camery.appearance-native-pending/local-v1'),command:AppearanceNativePrepareCommandSchema});
export interface AppearanceNativeSource{review:AppearanceReviewPending;acceptedReview:AppearanceRecognitionReviewReceipt}
export type AppearanceNativePending=AppearanceNativeSource&{schema:'camery.appearance-native-pending/local-v1';command:z.infer<typeof AppearanceNativePrepareCommandSchema>};
function capture<S extends z.ZodType>(schema:S,input:unknown,bytes:number,code:'INVALID_REQUEST'|'BAD_RESPONSE'='INVALID_REQUEST'):z.infer<S>{try{return schema.parse(snapshotJson(input,bytes,65536));}catch(problem){throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':code);}}

/** Captured historical review content only; import itself never confirms a current server record. */
export async function captureAppearanceNativeSource(input:unknown):Promise<AppearanceNativeSource>{
  const raw=capture(Source,input,APPEARANCE_NATIVE_PENDING_BYTES),review=await captureAppearanceReviewPending(raw.review),acceptedReview=await captureAppearanceReviewReceipt(raw.acceptedReview,review),plan=compilePendingAppearanceReview(review);
  if(acceptedReview.state!=='reviewed'||plan.state!=='reviewed'||plan.variants.length===0)throw new ApiError('INVALID_REQUEST');
  const value={review,acceptedReview};freezeScreenplayPreparation(value);return value;
}
export async function captureAppearanceNativePending(input:unknown):Promise<AppearanceNativePending>{
  const raw=capture(Pending,input,APPEARANCE_NATIVE_PENDING_BYTES),source=await captureAppearanceNativeSource({review:raw.review,acceptedReview:raw.acceptedReview}),command=raw.command,receipt=source.acceptedReview;
  if(command.reviewId!==receipt.reviewId||command.expectedReviewDigest!==receipt.reviewDigest||command.expectedProjectId!==receipt.reference.nativeProjectId||JSON.stringify(command.reference)!==JSON.stringify(receipt.reference))throw new ApiError('INVALID_REQUEST');
  const value={schema:raw.schema,...source,command};freezeScreenplayPreparation(value);return value;
}
export async function readAppearanceNativePending(bytes:Uint8Array):Promise<AppearanceNativePending>{
  if(bytes.byteLength>APPEARANCE_NATIVE_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let raw:unknown;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureAppearanceNativePending(raw);
}
export async function exportAppearanceNativePending(input:AppearanceNativePending):Promise<void>{
  const value=await captureAppearanceNativePending(input),blob=new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'});if(blob.size>APPEARANCE_NATIVE_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`appearance-native-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
/** Actual candidate response only. A review ACK inside a file cannot manufacture a native candidate ACK. */
export function captureAppearanceNativeCandidate(input:unknown,entry:AppearanceNativePending):WorkbenchCandidateDetail{
  const value=capture(WorkbenchCandidateDetailSchema,input,983_040,'BAD_RESPONSE'),command=entry.command,reference=command.reference,plan=compilePendingAppearanceReview(entry.review),ops=value.operations;
  if(!value.managed||value.source.kind!=='manual'||value.projectKey!==reference.projectKey||value.applicationId!==command.applicationId||value.authorKey!==reference.subjectId||value.authorId!==reference.authorId||value.baseRevision!==command.expectedSnapshotRevision||value.baseWriteVersion!==command.expectedWriteVersion||value.scope.kind!=='project'||value.scope.id!==reference.nativeProjectId||!ops||ops.length!==plan.variants.length||ops.some((op,index)=>op.kind!=='add'||op.collection!=='appearances'||op.selectable||op.target!==plan.variants[index]!.id)||new Set(ops.map(op=>op.operationId)).size!==ops.length)throw new ApiError('BAD_RESPONSE');
  freezeScreenplayPreparation(value);return value;
}
