import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewStartCommandSchema,TrendReviewPreparationSchema,trendReviewAnalysesEqual,type TrendReviewStartReceipt} from '@camery/ir/trend-review-start';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

export const TREND_REVIEW_PENDING_BYTES=262144;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Payload=z.strictObject({tenantId:IntakeIdSchema,userId:IntakeIdSchema,projectId:IntakeIdSchema,status:z.enum(['frozen','unknown']),command:TrendReviewStartCommandSchema,preparation:TrendReviewPreparationSchema}).refine(value=>{
  const command=value.command,prepared=value.preparation;
  return prepared.tenantId===value.tenantId&&prepared.projectKey===value.projectId&&prepared.subjectId===value.userId&&command.role===prepared.query.role
    &&trendReviewAnalysesEqual(command.analysis,prepared.query.analysis)&&command.expectedPreparationDigest===prepared.preparationDigest&&command.expectedPresetDigest===prepared.preset.digest;
});
export type TrendReviewPendingPayload=z.infer<typeof Payload>;
const FileSchema=z.strictObject({schema:z.literal('camery.trend-review-pending/local-v1'),commandDigest:Hash,payloadDigest:Hash,payload:Payload});
export function captureTrendReviewPending(input:unknown):Readonly<TrendReviewPendingPayload>{const value=Payload.parse(snapshotJson(input,TREND_REVIEW_PENDING_BYTES));freezeScreenplayPreparation(value);return value;}
export function trendReviewReceiptMatches(payload:TrendReviewPendingPayload,receipt:TrendReviewStartReceipt){
  const command=payload.command,prepared=payload.preparation;
  return receipt.tenantId===payload.tenantId&&receipt.projectKey===payload.projectId&&receipt.subjectId===payload.userId&&receipt.taskId===command.taskId&&receipt.role===command.role&&receipt.availableAt===command.availableAt
    &&receipt.preparationDigest===command.expectedPreparationDigest&&receipt.presetDigest===command.expectedPresetDigest&&receipt.sourceDigest===prepared.sourceDigest&&receipt.configHash===prepared.configHash
    &&JSON.stringify(receipt.source)===JSON.stringify(prepared.source);
}
function live(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
async function digests(value:Readonly<TrendReviewPendingPayload>,signal?:AbortSignal,isCurrent?:()=>boolean){
  live(signal,isCurrent);const {preparationDigest,...body}=value.preparation,preset=value.preparation.preset;let hashes:string[];
  try{hashes=await Promise.all([screenplayPreparationHash(value.command),screenplayPreparationHash(value),screenplayPreparationHash(body),screenplayPreparationHash({role:preset.role,taskBudget:preset.taskBudget,allocationBudget:preset.allocationBudget,model:preset.model})]);}catch{live(signal,isCurrent);throw new ApiError('HASH_FAILED');}
  live(signal,isCurrent);if(hashes[2]!==preparationDigest||hashes[3]!==preset.digest)throw new ApiError('PENDING_FILE_MISMATCH');return {commandDigest:hashes[0]!,payloadDigest:hashes[1]!};
}
/** File coherence is not server authority or proof that a previous request never reached the server. */
export async function parseTrendReviewPendingFile(input:Uint8Array|string,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<Readonly<TrendReviewPendingPayload>>{
  live(signal,isCurrent);let text:string;
  try{
    if(typeof input==='string'){if(input.length>TREND_REVIEW_PENDING_BYTES||new TextEncoder().encode(input).byteLength>TREND_REVIEW_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');if(!input.isWellFormed())throw new Error();text=input;}
    else{if(!(input instanceof Uint8Array))throw new Error();if(input.byteLength>TREND_REVIEW_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);}
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('PENDING_FILE_INVALID');}
  let file:z.infer<typeof FileSchema>,value:Readonly<TrendReviewPendingPayload>;
  try{file=FileSchema.parse(snapshotJson(JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text),TREND_REVIEW_PENDING_BYTES));value=captureTrendReviewPending(file.payload);}catch{throw new ApiError('PENDING_FILE_INVALID');}
  const actual=await digests(value,signal,isCurrent);if(actual.commandDigest!==file.commandDigest||actual.payloadDigest!==file.payloadDigest)throw new ApiError('PENDING_FILE_MISMATCH');return captureTrendReviewPending({...value,status:'unknown'});
}
export async function exportTrendReviewPending(input:unknown){
  const value=captureTrendReviewPending(input),actual=await digests(value),bytes=new TextEncoder().encode(JSON.stringify({schema:'camery.trend-review-pending/local-v1',...actual,payload:value})+'\n');
  if(bytes.byteLength>TREND_REVIEW_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const url=URL.createObjectURL(new Blob([bytes],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`trend-review-${value.command.taskId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
