import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {FoundationOutputSchema,EpisodeOutputSchema,Hash,Id,Integer,Stage} from '@camery/script/contracts';
import {DevelopmentOriginViewSchema,type DevelopmentRunView} from '@camery/script/http';
import type {DevelopmentStageDraft,DevelopmentReviewStage} from './development-stage-draft.js';

export const DEVELOPMENT_DRAFT_FILE_BYTES=8_388_608;
const raw=(max:number)=>z.string().max(max),world=FoundationOutputSchema.shape.world.shape,character=FoundationOutputSchema.shape.characters.element.shape,relationship=FoundationOutputSchema.shape.relationships.element.shape,mainline=FoundationOutputSchema.shape.mainline.shape,question=FoundationOutputSchema.shape.openQuestions.element.shape,episode=EpisodeOutputSchema.shape.episodes.element.shape;
// Local forms may be incomplete. Preserve raw values without granting the model-output contract's authority.
const RawFoundation=z.strictObject({...FoundationOutputSchema.shape,title:raw(120),world:z.strictObject({...world,setting:raw(1000),era:raw(200),rules:z.array(z.strictObject({...world.rules.element.shape,text:raw(1000)})).max(32)}),characters:z.array(z.strictObject({...character,name:raw(120),desire:raw(500),obstacle:raw(500),arc:raw(1000)})).max(32),relationships:z.array(z.strictObject({...relationship,text:raw(500)})).max(64),mainline:z.strictObject({...mainline,premise:raw(1000),centralConflict:raw(1000),stakes:raw(1000),progression:raw(2000),resolution:raw(1000),characterIds:z.array(mainline.characterIds.element).max(32)}),openQuestions:z.array(z.strictObject({...question,text:raw(500)})).max(16)});
const RawEpisodes=z.strictObject({episodes:z.array(z.strictObject({...episode,number:z.number(),title:raw(120),summary:raw(1200),goal:raw(500),conflict:raw(500),turn:raw(500),ending:raw(500),characterIds:z.array(episode.characterIds.element).max(32)})).max(100)});
const Draft=z.discriminatedUnion('stage',[z.strictObject({stage:z.literal('foundation'),output:RawFoundation,reason:raw(1000),mode:z.enum(['original','review'])}),z.strictObject({stage:z.literal('episodes'),output:RawEpisodes,reason:raw(1000),mode:z.enum(['original','review'])})]);
const Owner=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type DevelopmentDraftFileOwner=z.infer<typeof Owner>;
const Pin=z.strictObject({runId:Id,runDigest:Hash,stage:Stage,brief:z.strictObject({briefId:Id,revision:Integer.min(1),digest:Hash}),candidateDigest:Hash,foundationCandidateDigest:Hash.nullable(),foundationReviewDigest:Hash.nullable(),inherited:DevelopmentOriginViewSchema.shape.foundation});
const FileSchema=z.strictObject({schema:z.literal('camery.development-stage-draft/local-v1'),owner:Owner,pin:Pin,snapshot:Draft,savedAt:z.iso.datetime({precision:3}),authority:z.literal('local_edit_only')}).refine(value=>value.pin.stage===value.snapshot.stage);
export type DevelopmentDraftFile=z.infer<typeof FileSchema>;
export class DevelopmentDraftFileError extends Error{
  override readonly name='DevelopmentDraftFileError';
  constructor(readonly code:'INPUT_LIMIT'|'INVALID_FILE'|'UNAVAILABLE_SOURCE'){super(`Local development draft file failed (${code})`);}
}
function capture(input:unknown):DevelopmentDraftFile{
  try{return FileSchema.parse(snapshotJson(input,DEVELOPMENT_DRAFT_FILE_BYTES));}catch(problem){throw new DevelopmentDraftFileError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_FILE');}
}
function pin(detail:DevelopmentRunView,stage:DevelopmentReviewStage){
  const record=detail[stage];if(!record.candidate||record.review!==null||stage==='foundation'&&detail.origin?.foundation)throw new DevelopmentDraftFileError('UNAVAILABLE_SOURCE');
  return Pin.parse({runId:detail.runId,runDigest:detail.runDigest,stage,brief:{briefId:detail.brief.briefId,revision:detail.brief.revision,digest:detail.brief.digest},candidateDigest:record.candidate.digest,foundationCandidateDigest:stage==='episodes'?detail.foundation.candidate?.digest??null:null,foundationReviewDigest:stage==='episodes'?detail.foundation.review?.digest??null:null,inherited:detail.origin?.foundation??null});
}
export function readDevelopmentDraftFile(bytes:Uint8Array):DevelopmentDraftFile{
  if(bytes.byteLength>DEVELOPMENT_DRAFT_FILE_BYTES)throw new DevelopmentDraftFileError('INPUT_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new DevelopmentDraftFileError('INVALID_FILE');}return capture(input);
}
export type DevelopmentDraftFileMatch='same_stage'|'different_owner'|'different_stage'|'different_candidate'|'different_brief'|'different_upstream'|'unavailable';
export function developmentDraftFileMatch(file:DevelopmentDraftFile,owner:DevelopmentDraftFileOwner,detail:DevelopmentRunView,stage:DevelopmentReviewStage):DevelopmentDraftFileMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.projectKey!==owner.projectKey||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  if(file.snapshot.stage!==stage||file.pin.stage!==stage)return 'different_stage';
  let expected:z.infer<typeof Pin>;try{expected=pin(detail,stage);}catch{return 'unavailable';}
  if(file.pin.runId!==expected.runId||file.pin.runDigest!==expected.runDigest||file.pin.candidateDigest!==expected.candidateDigest)return 'different_candidate';
  if(file.pin.brief.briefId!==expected.brief.briefId||file.pin.brief.revision!==expected.brief.revision||file.pin.brief.digest!==expected.brief.digest)return 'different_brief';
  if(file.pin.foundationCandidateDigest!==expected.foundationCandidateDigest||file.pin.foundationReviewDigest!==expected.foundationReviewDigest||JSON.stringify(file.pin.inherited)!==JSON.stringify(expected.inherited))return 'different_upstream';
  return 'same_stage';
}
export function exportDevelopmentDraftFile(owner:DevelopmentDraftFileOwner,detail:DevelopmentRunView,snapshot:DevelopmentStageDraft):void{
  const file=capture({schema:'camery.development-stage-draft/local-v1',owner,pin:pin(detail,snapshot.stage),snapshot,savedAt:new Date().toISOString(),authority:'local_edit_only'}),blob=new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'});
  if(blob.size>DEVELOPMENT_DRAFT_FILE_BYTES)throw new DevelopmentDraftFileError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`development-${snapshot.stage}-local-draft-${file.pin.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
