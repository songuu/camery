import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {CrewAnswerCommandSchema,CrewQuestionSchema,type CrewQuestion} from '@camery/ir/crew';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {CrewQuestionRecordHeaderSchema,CrewQuestionAnswerValueSchema} from '@camery/ir/crew-question';
import {ApiError,type ApiClient} from './api.js';
import {readCrewQuestionRecordValue} from './crew-question-record-download.js';

const PENDING_BYTES=1_048_576;
// Accept the existing indented export while keeping the captured command's compact 1 MiB boundary.
export const CREW_ANSWER_PENDING_FILE_BYTES=2_097_152;
const Pending=z.strictObject({schema:z.literal('camery.crew-answer-pending/local-v1'),tenantId:IntakeIdSchema,projectId:IntakeIdSchema,userId:IntakeIdSchema,question:CrewQuestionSchema,command:CrewAnswerCommandSchema}).refine(value=>value.question.status==='open'&&value.question.answer===null&&value.question.answerable&&value.command.taskId===value.question.taskId&&value.command.questionId===value.question.questionId&&value.command.expectedQuestionDigest===value.question.questionDigest&&(value.question.choices.length===0||value.question.choices.includes(value.command.value)));
export type CrewAnswerPending=z.infer<typeof Pending>;
export type CrewAnswerConfirmation={kind:'matched';source:'answer_response'|'stored_record';taskId:string;questionId:string;questionDigest:string;actorId:string;value:string;delivery:'none'|'pending'|'delivered';recordDigest:string|null}|{kind:'open'|'different'};
function immutable<T>(value:T):T{if(value&&typeof value==='object'){for(const child of Object.values(value))immutable(child);Object.freeze(value);}return value;}
function pending(input:unknown):CrewAnswerPending{try{const parsed=Pending.safeParse(snapshotJson(input,PENDING_BYTES,131072));if(parsed.success)return immutable(parsed.data);}catch{/* Normalize local diagnostics without exposing the answer. */}throw new ApiError('INVALID_REQUEST');}
function current(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
export function captureCrewAnswerPending(scope:{tenantId:string;projectId:string;userId:string},question:CrewQuestion,value:string):CrewAnswerPending{
  return pending({schema:'camery.crew-answer-pending/local-v1',...scope,question,command:{taskId:question.taskId,questionId:question.questionId,expectedQuestionDigest:question.questionDigest,value}});
}

/** A recovery file supplies local intent only. It neither authenticates an actor nor proves a stored answer. */
export async function parseCrewAnswerPendingFile(input:Uint8Array|string,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<CrewAnswerPending>{
  current(signal,isCurrent);let text:string;
  try{
    if(typeof input==='string'){if(input.length>CREW_ANSWER_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');if(!input.isWellFormed())throw new ApiError('INVALID_REQUEST');if(new TextEncoder().encode(input).byteLength>CREW_ANSWER_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');text=input;}
    else{if(!(input instanceof Uint8Array))throw new ApiError('INVALID_REQUEST');if(input.byteLength>CREW_ANSWER_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);}
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('INVALID_REQUEST');}
  let value:unknown;try{value=JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text);}catch{throw new ApiError('INVALID_REQUEST');}
  const entry=pending(value),question=entry.question;
  // Same immutable body and ordering as createQuestion(), excluding answer, status and presentation metadata.
  const body={version:1,questionId:question.questionId,taskId:question.taskId,scope:{tenantId:entry.tenantId,projectId:entry.projectId},objectIds:question.objectIds,prompt:question.prompt,choices:question.choices};
  const serialized=JSON.stringify(body,(_key:string,nested:unknown)=>nested!==null&&typeof nested==='object'&&!Array.isArray(nested)?Object.fromEntries(Object.entries(nested).sort(([left],[right])=>left<right?-1:left>right?1:0)):nested);
  if(!globalThis.crypto?.subtle)throw new ApiError('HASH_FAILED');let result:ArrayBuffer;
  try{result=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(serialized));}catch{throw new ApiError('HASH_FAILED');}current(signal,isCurrent);
  const digest=Array.from(new Uint8Array(result),byte=>byte.toString(16).padStart(2,'0')).join('');
  if(digest!==question.questionDigest||digest!==entry.command.expectedQuestionDigest)throw new ApiError('PENDING_QUESTION_MISMATCH');
  return entry;
}

/** No credential or browser persistence. The original actor, question and exact command are retained for explicit recovery. */
export function exportCrewAnswerPending(input:CrewAnswerPending):void{
  const entry=pending(input),url=URL.createObjectURL(new Blob([JSON.stringify(entry,null,2)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download='crew-answer-pending.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}

/** An excerpt confirms a short answer only when explicitly complete; longer answers use the original full record. */
export async function confirmCrewAnswerPending(client:Pick<ApiClient,'crewQuestionRecordHeader'|'crewQuestionRecordValue'>,input:CrewAnswerPending,summary?:unknown,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<CrewAnswerConfirmation>{
  const entry=pending(input),{command}=entry;current(signal,isCurrent);
  const matched=(source:'answer_response'|'stored_record',delivery:'none'|'pending'|'delivered',recordDigest:string|null,value:string):CrewAnswerConfirmation=>({kind:'matched',source,taskId:command.taskId,questionId:command.questionId,questionDigest:command.expectedQuestionDigest,actorId:entry.userId,value,delivery,recordDigest});
  if(summary!==undefined){
    let copied:unknown;try{copied=snapshotJson(summary,PENDING_BYTES,131072);}catch{/* An unusable summary is not proof of failure or a replacement for the original record. */}
    const parsed=CrewQuestionSchema.safeParse(copied);
    if(parsed.success){const value=parsed.data;if(value.taskId===command.taskId&&value.questionId===command.questionId&&value.questionDigest===command.expectedQuestionDigest&&value.status==='answered'&&value.answer!==null&&value.answer.actorId===entry.userId&&!value.answer.truncated&&value.answer.excerpt===command.value){current(signal,isCurrent);return matched('answer_response',value.delivery,null,value.answer.excerpt);}}
  }
  current(signal,isCurrent);
  const parsedHeader=CrewQuestionRecordHeaderSchema.safeParse(await client.crewQuestionRecordHeader(entry.projectId,{taskId:command.taskId,questionId:command.questionId,expectedQuestionDigest:command.expectedQuestionDigest},entry.tenantId,entry.userId,signal));current(signal,isCurrent);
  if(!parsedHeader.success)throw new ApiError('BAD_RESPONSE');const header=parsedHeader.data;
  if(header.tenantId!==entry.tenantId||header.projectKey!==entry.projectId||header.subjectId!==entry.userId||header.taskId!==command.taskId||header.questionId!==command.questionId||header.questionDigest!==command.expectedQuestionDigest)throw new ApiError('BAD_RESPONSE');
  if(header.status==='open')return {kind:'open'};
  if(!header.answer)throw new ApiError('BAD_RESPONSE');
  const loaded=await readCrewQuestionRecordValue(client,entry.projectId,entry.tenantId,entry.userId,{taskId:command.taskId,questionId:command.questionId,expectedQuestionDigest:command.expectedQuestionDigest,expectedRecordDigest:header.recordDigest,section:'answer',expectedDigest:header.answer.record.digest},header.answer.record,signal,isCurrent);current(signal,isCurrent);
  const parsedAnswer=CrewQuestionAnswerValueSchema.safeParse(loaded.value);if(!parsedAnswer.success||parsedAnswer.data.actorId!==header.answer.actorId)throw new ApiError('BAD_RESPONSE');const answer=parsedAnswer.data;
  if(answer.actorId!==entry.userId||typeof answer.value!=='string'||answer.value!==command.value)return {kind:'different'};
  return matched('stored_record',header.capturedDelivery,header.recordDigest,answer.value);
}
