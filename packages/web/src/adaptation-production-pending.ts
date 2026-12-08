import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {AdaptationProductionStartCommandSchema,AdaptationProductionPreparationSchema} from '@camery/ir/adaptation-production-start';
import type {AdaptationProductionStartReceipt} from '@camery/ir/adaptation-production-start';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

export const ADAPTATION_PRODUCTION_PENDING_BYTES=65536;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Payload=z.strictObject({tenantId:IntakeIdSchema,userId:IntakeIdSchema,projectId:IntakeIdSchema,status:z.enum(['frozen','unknown']),command:AdaptationProductionStartCommandSchema,preparation:AdaptationProductionPreparationSchema}).refine(value=>{
  const command=value.command,prepared=value.preparation;
  return prepared.tenantId===value.tenantId&&prepared.projectKey===value.projectId&&prepared.subjectId===value.userId
    &&prepared.source.documentId===command.documentId&&prepared.source.kind===command.kind&&prepared.source.revision===command.expectedRevision&&prepared.source.sourceDigest===command.expectedSourceDigest
    &&prepared.outlineBrief.briefId===command.briefId&&prepared.outlineBrief.revision===command.expectedBriefRevision&&prepared.outlineBrief.digest===command.expectedBriefDigest
    &&prepared.chunkLimits.maxCharacters===command.chunkLimits.maxCharacters&&prepared.chunkLimits.maxBytes===command.chunkLimits.maxBytes
    &&prepared.biblePresetDigest===command.expectedBiblePresetDigest&&prepared.outlinePresetDigest===command.expectedOutlinePresetDigest&&prepared.preparationDigest===command.expectedPreparationDigest;
});
export type AdaptationProductionPendingPayload=z.infer<typeof Payload>;
const FileSchema=z.strictObject({schema:z.literal('camery.adaptation-production-pending/local-v1'),commandDigest:Hash,payloadDigest:Hash,payload:Payload});
export function captureAdaptationProductionPending(input:unknown):Readonly<AdaptationProductionPendingPayload>{
  const value=Payload.parse(snapshotJson(input,ADAPTATION_PRODUCTION_PENDING_BYTES));freezeScreenplayPreparation(value);return value;
}
export function adaptationProductionReceiptMatches(payload:AdaptationProductionPendingPayload,receipt:AdaptationProductionStartReceipt):boolean{
  const command=payload.command;
  return receipt.tenantId===payload.tenantId&&receipt.projectKey===payload.projectId&&receipt.authorId===payload.userId&&receipt.productionId===command.productionId
    &&receipt.source.documentId===command.documentId&&receipt.source.kind===command.kind&&receipt.source.revision===command.expectedRevision&&receipt.source.sourceDigest===command.expectedSourceDigest
    &&receipt.outlineBrief.briefId===command.briefId&&receipt.outlineBrief.revision===command.expectedBriefRevision&&receipt.outlineBrief.digest===command.expectedBriefDigest
    &&receipt.chunkLimits.maxCharacters===command.chunkLimits.maxCharacters&&receipt.chunkLimits.maxBytes===command.chunkLimits.maxBytes&&receipt.preparationDigest===command.expectedPreparationDigest
    &&receipt.biblePresetDigest===command.expectedBiblePresetDigest&&receipt.outlinePresetDigest===command.expectedOutlinePresetDigest;
}
function live(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
async function digests(value:Readonly<AdaptationProductionPendingPayload>,signal?:AbortSignal,isCurrent?:()=>boolean){
  live(signal,isCurrent);const{preparationDigest,...body}=value.preparation;let hashes:string[];
  try{hashes=await Promise.all([screenplayPreparationHash(value.command),screenplayPreparationHash(value),screenplayPreparationHash(body)]);}catch{live(signal,isCurrent);throw new ApiError('HASH_FAILED');}
  live(signal,isCurrent);if(hashes[2]!==preparationDigest)throw new ApiError('PENDING_FILE_MISMATCH');
  return {commandDigest:hashes[0]!,payloadDigest:hashes[1]!};
}
/** Local hashes establish complete-file coherence; they are neither authorization nor a saved-server receipt. */
export async function parseAdaptationProductionPendingFile(input:Uint8Array|string,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<Readonly<AdaptationProductionPendingPayload>>{
  live(signal,isCurrent);let text:string;
  try{
    if(typeof input==='string'){if(input.length>ADAPTATION_PRODUCTION_PENDING_BYTES||new TextEncoder().encode(input).byteLength>ADAPTATION_PRODUCTION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');if(!input.isWellFormed())throw new Error();text=input;}
    else{if(!(input instanceof Uint8Array))throw new Error();if(input.byteLength>ADAPTATION_PRODUCTION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);}
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('PENDING_FILE_INVALID');}
  let file:z.infer<typeof FileSchema>,value:Readonly<AdaptationProductionPendingPayload>;
  try{file=FileSchema.parse(snapshotJson(JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text),ADAPTATION_PRODUCTION_PENDING_BYTES));value=captureAdaptationProductionPending(file.payload);}catch{throw new ApiError('PENDING_FILE_INVALID');}
  const actual=await digests(value,signal,isCurrent);
  if(actual.commandDigest!==file.commandDigest||actual.payloadDigest!==file.payloadDigest)throw new ApiError('PENDING_FILE_MISMATCH');
  // A file marked frozen cannot establish that no request was sent before it was exported.
  return captureAdaptationProductionPending({...value,status:'unknown'});
}
export async function exportAdaptationProductionPending(input:unknown):Promise<void>{
  const value=captureAdaptationProductionPending(input),actual=await digests(value),bytes=new TextEncoder().encode(JSON.stringify({schema:'camery.adaptation-production-pending/local-v1',...actual,payload:value},null,2)+'\n');
  if(bytes.byteLength>ADAPTATION_PRODUCTION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`adaptation-production-${encodeURIComponent(value.command.productionId)}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
