import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TREND_REVIEW_ANSWER_PREPARATION_BYTES,TrendReviewAnswerCommandSchema,TrendReviewAnswerPreparationSchema,trendReviewAnswerSignalBody,trendReviewAnswerReceiptMatches,type TrendReviewAnswerReceipt} from '@camery/ir/trend-review-answer';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

export const TREND_REVIEW_ANSWER_PENDING_BYTES=262144;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Payload=z.strictObject({tenantId:IntakeIdSchema,userId:IntakeIdSchema,projectId:IntakeIdSchema,status:z.enum(['frozen','unknown']),command:TrendReviewAnswerCommandSchema,preparation:TrendReviewAnswerPreparationSchema}).refine(value=>{
  const command=value.command,prepared=value.preparation,saved=prepared.receipt,gate=prepared.gate;
  return saved.tenantId===value.tenantId&&saved.projectKey===value.projectId&&saved.subjectId===value.userId&&JSON.stringify(command.command)===JSON.stringify(prepared.command)&&command.expectedRegistrationDigest===saved.registrationDigest
    &&command.gateKey===gate.gateKey&&command.expectedQuestionDigest===gate.question.questionDigest&&gate.question.choices.includes(command.answer);
});
export type TrendReviewAnswerPendingPayload=z.infer<typeof Payload>;
const FileSchema=z.strictObject({schema:z.literal('camery.trend-review-answer-pending/local-v1'),commandDigest:Hash,payloadDigest:Hash,payload:Payload});
export function captureTrendReviewAnswerPending(input:unknown):Readonly<TrendReviewAnswerPendingPayload>{const value=Payload.parse(snapshotJson(input,TREND_REVIEW_ANSWER_PENDING_BYTES));freezeScreenplayPreparation(value);return value;}
export function captureTrendReviewAnswerPreparation(input:unknown){const value=TrendReviewAnswerPreparationSchema.parse(snapshotJson(input,TREND_REVIEW_ANSWER_PREPARATION_BYTES));freezeScreenplayPreparation(value);return value;}
function live(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
async function digests(value:Readonly<TrendReviewAnswerPendingPayload>,signal?:AbortSignal,isCurrent?:()=>boolean){
  live(signal,isCurrent);const saved=value.preparation.receipt,{receiptDigest,...receipt}=saved,{status:_status,questionDigest,...question}=value.preparation.gate.question;let hashes:string[];
  try{hashes=await Promise.all([screenplayPreparationHash(value.command),screenplayPreparationHash(value),screenplayPreparationHash(value.preparation.command),screenplayPreparationHash(receipt),screenplayPreparationHash(question),screenplayPreparationHash(trendReviewAnswerSignalBody(value.tenantId,value.projectId,value.userId,value.command))]);}catch{live(signal,isCurrent);throw new ApiError('HASH_FAILED');}
  live(signal,isCurrent);if(hashes[2]!==saved.commandDigest||hashes[3]!==receiptDigest||hashes[4]!==questionDigest||value.command.signalId!==`trend-answer_${hashes[5]}`)throw new ApiError('PENDING_FILE_MISMATCH');return {commandDigest:hashes[0]!,payloadDigest:hashes[1]!};
}
export async function freezeTrendReviewAnswer(input:unknown,answer:string,signal?:AbortSignal,isCurrent?:()=>boolean){
  live(signal,isCurrent);const preparation=captureTrendReviewAnswerPreparation(input),saved=preparation.receipt,gate=preparation.gate;
  if(!gate.question.choices.includes(answer))throw new ApiError('INVALID_REQUEST');const body={command:preparation.command,expectedRegistrationDigest:saved.registrationDigest,gateKey:gate.gateKey,expectedQuestionDigest:gate.question.questionDigest,answer};
  let digest:string;try{digest=await screenplayPreparationHash(trendReviewAnswerSignalBody(saved.tenantId,saved.projectKey,saved.subjectId,body));}catch{live(signal,isCurrent);throw new ApiError('HASH_FAILED');}live(signal,isCurrent);
  const payload=captureTrendReviewAnswerPending({tenantId:saved.tenantId,userId:saved.subjectId,projectId:saved.projectKey,status:'frozen',command:{...body,signalId:`trend-answer_${digest}`},preparation});await digests(payload,signal,isCurrent);return payload;
}
export function trendReviewAnswerPendingReceiptMatches(value:TrendReviewAnswerPendingPayload,receipt:TrendReviewAnswerReceipt){return receipt.start.tenantId===value.tenantId&&receipt.start.projectKey===value.projectId&&receipt.start.subjectId===value.userId&&receipt.start.receiptDigest===value.preparation.receipt.receiptDigest&&JSON.stringify(receipt.question)===JSON.stringify(value.preparation.gate.question)&&trendReviewAnswerReceiptMatches(value.command,receipt);}
/** Local coherence is not authority or proof that a prior answer request did not reach the server. */
export async function parseTrendReviewAnswerPendingFile(input:Uint8Array|string,signal?:AbortSignal,isCurrent?:()=>boolean){
  live(signal,isCurrent);let text:string;
  try{if(typeof input==='string'){if(input.length>TREND_REVIEW_ANSWER_PENDING_BYTES||new TextEncoder().encode(input).byteLength>TREND_REVIEW_ANSWER_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');if(!input.isWellFormed())throw new Error();text=input;}else{if(!(input instanceof Uint8Array))throw new Error();if(input.byteLength>TREND_REVIEW_ANSWER_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);}}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('PENDING_FILE_INVALID');}
  let file:z.infer<typeof FileSchema>,value:Readonly<TrendReviewAnswerPendingPayload>;
  try{file=FileSchema.parse(snapshotJson(JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text),TREND_REVIEW_ANSWER_PENDING_BYTES));value=captureTrendReviewAnswerPending(file.payload);}catch{throw new ApiError('PENDING_FILE_INVALID');}
  const actual=await digests(value,signal,isCurrent);if(actual.commandDigest!==file.commandDigest||actual.payloadDigest!==file.payloadDigest)throw new ApiError('PENDING_FILE_MISMATCH');return captureTrendReviewAnswerPending({...value,status:'unknown'});
}
export async function exportTrendReviewAnswerPending(input:unknown){
  const value=captureTrendReviewAnswerPending(input),actual=await digests(value),bytes=new TextEncoder().encode(JSON.stringify({schema:'camery.trend-review-answer-pending/local-v1',...actual,payload:value})+'\n');
  if(bytes.byteLength>TREND_REVIEW_ANSWER_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const url=URL.createObjectURL(new Blob([bytes],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`trend-answer-${value.command.signalId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
