import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {CrewAnswerCommandSchema,type CrewQuestion} from '@camery/ir/crew';

export const CREW_ANSWER_DRAFT_BYTES=65536;
const Owner=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type CrewAnswerDraftOwner=z.infer<typeof Owner>;
const File=z.strictObject({schema:z.literal('camery.crew-answer-draft/local-v1'),owner:Owner,question:z.strictObject({taskId:CrewAnswerCommandSchema.shape.taskId,questionId:CrewAnswerCommandSchema.shape.questionId,questionDigest:CrewAnswerCommandSchema.shape.expectedQuestionDigest}),value:z.string().max(8000),savedAt:z.iso.datetime({precision:3}),authority:z.literal('local_edit_only')});
export type CrewAnswerDraftFile=z.infer<typeof File>;
export class CrewAnswerDraftError extends Error{
  override readonly name='CrewAnswerDraftError';
  constructor(readonly code:'INPUT_LIMIT'|'INVALID_FILE'){super(`Local crew answer draft failed (${code})`);}
}
function capture(input:unknown):CrewAnswerDraftFile{
  try{const file=File.parse(snapshotJson(input,CREW_ANSWER_DRAFT_BYTES));Object.freeze(file.owner);Object.freeze(file.question);return Object.freeze(file);}catch(problem){throw new CrewAnswerDraftError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_FILE');}
}
export function readCrewAnswerDraft(bytes:Uint8Array):CrewAnswerDraftFile{
  if(bytes.byteLength>CREW_ANSWER_DRAFT_BYTES)throw new CrewAnswerDraftError('INPUT_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new CrewAnswerDraftError('INVALID_FILE');}return capture(input);
}
export type CrewAnswerDraftMatch='same_question'|'different_owner'|'different_question'|'question_changed'|'question_closed'|'not_a_choice';
export function crewAnswerDraftMatch(file:CrewAnswerDraftFile,owner:CrewAnswerDraftOwner,question:CrewQuestion):CrewAnswerDraftMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.projectKey!==owner.projectKey||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  if(file.question.taskId!==question.taskId||file.question.questionId!==question.questionId)return 'different_question';
  if(file.question.questionDigest!==question.questionDigest)return 'question_changed';
  if(question.status!=='open')return 'question_closed';
  if(question.choices.length>0&&file.value!==''&&!question.choices.includes(file.value))return 'not_a_choice';
  return 'same_question';
}
/** Raw answer text only: empty and unfinished input is not coerced into a submit-ready command. */
export function exportCrewAnswerDraft(owner:CrewAnswerDraftOwner,question:CrewQuestion,value:string):void{
  const file=capture({schema:'camery.crew-answer-draft/local-v1',owner,question:{taskId:question.taskId,questionId:question.questionId,questionDigest:question.questionDigest},value,savedAt:new Date().toISOString(),authority:'local_edit_only'}),blob=new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'});
  if(blob.size>CREW_ANSWER_DRAFT_BYTES)throw new CrewAnswerDraftError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download='crew-answer-local-draft.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
