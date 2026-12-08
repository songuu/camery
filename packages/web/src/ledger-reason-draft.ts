import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ScreenplayLedgerPrepareCommandSchema,type ScreenplayLedgerPrepareCommand} from '@camery/ir/screenplay-ledger';
import {ScreenplayLedgerReviewContextSchema,ScreenplayLedgerReviewIssueSchema,type ScreenplayLedgerReviewContext} from '@camery/ir/screenplay-ledger-review';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const LEDGER_REASON_DRAFT_BYTES=8_388_608;
const Owner=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type LedgerReasonDraftOwner=z.infer<typeof Owner>;
const Context=ScreenplayLedgerReviewContextSchema.shape;
const Pin=z.strictObject({source:ScreenplayLedgerPrepareCommandSchema,preparationDigest:Context.preparationDigest,candidateDigest:Context.candidateDigest,draftDigest:Context.draftDigest,contextDigest:Context.contextDigest,issuesDigest:Context.contextDigest});
const Reason=z.strictObject({code:ScreenplayLedgerReviewIssueSchema.shape.code,path:ScreenplayLedgerReviewIssueSchema.shape.path,reason:z.string().max(1000)});
const File=z.strictObject({schema:z.literal('camery.ledger-reason-draft/local-v1'),owner:Owner,pin:Pin,reasons:z.array(Reason).max(4096).refine(rows=>new Set(rows.map(row=>JSON.stringify([row.code,row.path]))).size===rows.length),savedAt:z.iso.datetime({precision:3}),authority:z.literal('local_edit_only')});
export type LedgerReasonDraftFile=z.infer<typeof File>;
export class LedgerReasonDraftError extends Error{
  override readonly name='LedgerReasonDraftError';
  constructor(readonly code:'INPUT_LIMIT'|'INVALID_FILE'|'UNAVAILABLE_SOURCE'){super(`Local ledger reason draft failed (${code})`);}
}
function capture(input:unknown):LedgerReasonDraftFile{
  try{const file=File.parse(snapshotJson(input,LEDGER_REASON_DRAFT_BYTES));freezeScreenplayPreparation(file);return file;}catch(problem){throw new LedgerReasonDraftError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_FILE');}
}
function pin(owner:LedgerReasonDraftOwner,source:ScreenplayLedgerPrepareCommand,view:ScreenplayLedgerReviewContext):z.infer<typeof Pin>{
  if(view.tenantId!==owner.tenantId||view.projectKey!==owner.projectKey||view.candidateId!==source.candidateId||view.scriptCandidateId!==source.scriptCandidateId||view.nativeProjectId!==source.nativeProjectId||view.episodeId!==source.episodeId||view.priorReview!==null)throw new LedgerReasonDraftError('UNAVAILABLE_SOURCE');
  try{return Pin.parse(snapshotJson({source,preparationDigest:view.preparationDigest,candidateDigest:view.candidateDigest,draftDigest:view.draftDigest,contextDigest:view.contextDigest,issuesDigest:view.sections.issues.digest},32768));}catch{throw new LedgerReasonDraftError('UNAVAILABLE_SOURCE');}
}
export type LedgerReasonDraftMatch='same_source'|'different_owner'|'different_source'|'unavailable';
export function ledgerReasonDraftMatch(file:LedgerReasonDraftFile,owner:LedgerReasonDraftOwner,source:ScreenplayLedgerPrepareCommand,view:ScreenplayLedgerReviewContext):LedgerReasonDraftMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.projectKey!==owner.projectKey||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  try{return JSON.stringify(file.pin)===JSON.stringify(pin(owner,source,view))?'same_source':'different_source';}catch{return 'unavailable';}
}
export function readLedgerReasonDraft(bytes:Uint8Array):LedgerReasonDraftFile{
  if(bytes.byteLength>LEDGER_REASON_DRAFT_BYTES)throw new LedgerReasonDraftError('INPUT_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new LedgerReasonDraftError('INVALID_FILE');}return capture(input);
}
export function ledgerReasonDraftMap(file:LedgerReasonDraftFile):Map<string,string>{return new Map(file.reasons.map(row=>[JSON.stringify([row.code,row.path]),row.reason] as const));}
/** All raw reason entries travel as unique rows; an unfinished reason is never coerced into an approved waiver. */
export function exportLedgerReasonDraft(owner:LedgerReasonDraftOwner,source:ScreenplayLedgerPrepareCommand,view:ScreenplayLedgerReviewContext,reasons:ReadonlyMap<string,string>):void{
  const originalPin=pin(owner,source,view);let rows:unknown;
  try{rows=Array.from(reasons,([key,reason])=>{const pair=z.tuple([z.string(),z.string()]).parse(JSON.parse(key));return {code:pair[0],path:pair[1],reason};});}catch{throw new LedgerReasonDraftError('INVALID_FILE');}
  const file=capture({schema:'camery.ledger-reason-draft/local-v1',owner,pin:originalPin,reasons:rows,savedAt:new Date().toISOString(),authority:'local_edit_only'}),blob=new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'});
  if(blob.size>LEDGER_REASON_DRAFT_BYTES)throw new LedgerReasonDraftError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`ledger-reasons-local-draft-${source.candidateId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
