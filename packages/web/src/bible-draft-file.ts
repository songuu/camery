import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {BibleConfirmSchema,BibleSourceSchema,BibleCandidateViewSchema,BibleRunViewSchema,type BibleCandidateView,type BibleRunView} from '@camery/bible/http';
import type {BibleSessionDraft} from './bible-session-draft.js';

export const BIBLE_DRAFT_FILE_BYTES=8_388_608;
const Owner=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type BibleDraftFileOwner=z.infer<typeof Owner>;
export type BibleDraftFileSnapshot=Pick<BibleSessionDraft,'draft'|'reason'|'tab'>;
const group=BibleConfirmSchema.shape.groups.element;
const Draft=z.strictObject({groups:z.array(z.strictObject({...group.shape,name:z.string().max(120)})).max(4096),rejectedEntityIds:BibleConfirmSchema.shape.rejectedEntityIds,selectedRelationIds:BibleConfirmSchema.shape.selectedRelationIds,selectedClaimIds:BibleConfirmSchema.shape.selectedClaimIds});
const FileSchema=z.strictObject({schema:z.literal('camery.bible-review-draft/local-v1'),owner:Owner,pin:z.strictObject({runId:BibleRunViewSchema.shape.runId,runDigest:BibleCandidateViewSchema.shape.digest.nullable(),candidateDigest:BibleCandidateViewSchema.shape.digest,source:BibleSourceSchema}),snapshot:z.strictObject({draft:Draft,reason:z.string().max(1000),tab:z.enum(['entities','relations','claims','suggestions'])}),savedAt:z.iso.datetime({precision:3}),authority:z.literal('local_edit_only')});
export type BibleDraftFile=z.infer<typeof FileSchema>;
export class BibleDraftFileError extends Error{
  override readonly name='BibleDraftFileError';
  constructor(readonly code:'INPUT_LIMIT'|'INVALID_FILE'|'UNAVAILABLE_SOURCE'){super(`Local StoryBible draft file failed (${code})`);}
}
function capture(input:unknown):BibleDraftFile{
  try{return FileSchema.parse(snapshotJson(input,BIBLE_DRAFT_FILE_BYTES));}catch(problem){throw new BibleDraftFileError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_FILE');}
}
export function readBibleDraftFile(bytes:Uint8Array):BibleDraftFile{
  if(bytes.byteLength>BIBLE_DRAFT_FILE_BYTES)throw new BibleDraftFileError('INPUT_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new BibleDraftFileError('INVALID_FILE');}return capture(input);
}
/** Membership stays safe for existing editors, while unfinished names and rejected-entity associations remain raw. */
function originalMembership(file:BibleDraftFile,candidate:BibleCandidateView):boolean{
  const draft=file.snapshot.draft,entities=new Map(candidate.entities.map(item=>[item.id,item])),relations=new Set(candidate.relations.map(item=>item.id)),claims=new Set(candidate.claims.map(item=>item.id));
  if(entities.size!==candidate.entities.length||relations.size!==candidate.relations.length||claims.size!==candidate.claims.length)return false;
  const partition=[...draft.groups.flatMap(item=>item.memberIds),...draft.rejectedEntityIds];
  return partition.length===entities.size&&new Set(partition).size===entities.size&&partition.every(id=>entities.has(id))
    &&new Set(draft.groups.map(item=>item.id)).size===draft.groups.length&&draft.groups.every(item=>new Set(item.memberIds.map(id=>entities.get(id)!.kind)).size===1)
    &&new Set(draft.selectedRelationIds).size===draft.selectedRelationIds.length&&draft.selectedRelationIds.every(id=>relations.has(id))
    &&new Set(draft.selectedClaimIds).size===draft.selectedClaimIds.length&&draft.selectedClaimIds.every(id=>claims.has(id));
}
export type BibleDraftFileMatch='same_candidate'|'different_owner'|'different_candidate'|'different_source'|'reviewed'|'invalid_members';
export function bibleDraftFileMatch(file:BibleDraftFile,owner:BibleDraftFileOwner,detail:BibleRunView,candidate:BibleCandidateView):BibleDraftFileMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.projectKey!==owner.projectKey||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  if(file.pin.runId!==detail.runId||file.pin.candidateDigest!==candidate.digest||detail.candidateDigest!==candidate.digest||file.pin.runDigest!==null&&detail.runDigest!==undefined&&file.pin.runDigest!==detail.runDigest)return 'different_candidate';
  if((Object.keys(file.pin.source) as Array<keyof typeof file.pin.source>).some(key=>file.pin.source[key]!==detail.source[key]))return 'different_source';
  if(detail.review!==null)return 'reviewed';
  return originalMembership(file,candidate)?'same_candidate':'invalid_members';
}
/** No review command, selection intent, history stack, candidate body or source text is exported. */
export function exportBibleDraftFile(owner:BibleDraftFileOwner,detail:BibleRunView,candidate:BibleCandidateView,snapshot:BibleDraftFileSnapshot):void{
  if(detail.review!==null||detail.candidateDigest!==candidate.digest)throw new BibleDraftFileError('UNAVAILABLE_SOURCE');
  const file=capture({schema:'camery.bible-review-draft/local-v1',owner,pin:{runId:detail.runId,runDigest:detail.runDigest??null,candidateDigest:candidate.digest,source:detail.source},snapshot,savedAt:new Date().toISOString(),authority:'local_edit_only'}),blob=new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'});
  if(blob.size>BIBLE_DRAFT_FILE_BYTES)throw new BibleDraftFileError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`story-bible-local-draft-${file.pin.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
