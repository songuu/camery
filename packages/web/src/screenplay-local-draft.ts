import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ScreenplayRecordsHeaderSchema,type ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {SCREENPLAY_REVIEW_COMMAND_BYTES} from '@camery/ir/screenplay-review';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const SCREENPLAY_LOCAL_DRAFT_BYTES=SCREENPLAY_REVIEW_COMMAND_BYTES+65536;
const Owner=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type ScreenplayLocalDraftOwner=z.infer<typeof Owner>;
const Source=ScreenplayRecordsHeaderSchema.pick({contractVersion:true,tenantId:true,projectKey:true,candidateId:true,variant:true,candidateDigest:true,preparationDigest:true,contextDigest:true,reportDigest:true,outputDigest:true,nativeProjectId:true,sourceSnapshotRevision:true,sourcePackageDigest:true,episode:true,createdAt:true}).extend({variant:z.literal('candidate')});
type Source=z.infer<typeof Source>;
const FileSchema=z.strictObject({schema:z.literal('camery.screenplay-local-draft/local-v1'),owner:Owner,source:Source,savedAt:z.iso.datetime({precision:3}),editorText:z.string().max(SCREENPLAY_REVIEW_COMMAND_BYTES),authority:z.literal('local_edit_only')}).refine(file=>file.owner.tenantId===file.source.tenantId&&file.owner.projectKey===file.source.projectKey&&file.source.outputDigest===file.source.candidateDigest);
export type ScreenplayLocalDraftFile=z.infer<typeof FileSchema>;
export class ScreenplayLocalDraftError extends Error{
  override readonly name='ScreenplayLocalDraftError';
  constructor(readonly code:'INVALID_FILE'|'INPUT_LIMIT'){super(`Screenplay local draft file failed (${code})`);}
}

/** The editor text is deliberately not parsed as a screenplay: incomplete JSON must survive a save. */
export function captureScreenplayLocalDraftFile(input:unknown):ScreenplayLocalDraftFile{
  try{const file=FileSchema.parse(snapshotJson(input,SCREENPLAY_LOCAL_DRAFT_BYTES));freezeScreenplayPreparation(file);return file;}
  catch(problem){throw new ScreenplayLocalDraftError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_FILE');}
}
export function readScreenplayLocalDraftFile(bytes:Uint8Array):ScreenplayLocalDraftFile{
  if(bytes.byteLength>SCREENPLAY_LOCAL_DRAFT_BYTES)throw new ScreenplayLocalDraftError('INPUT_LIMIT');
  let input:unknown;
  try{const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);input=JSON.parse(raw.startsWith('\uFEFF')?raw.slice(1):raw);}
  catch{throw new ScreenplayLocalDraftError('INVALID_FILE');}
  return captureScreenplayLocalDraftFile(input);
}
export function screenplayLocalDraftSourceKey(source:Source|ScreenplayRecordsHeader):string{
  return JSON.stringify([source.contractVersion,source.tenantId,source.projectKey,source.candidateId,source.variant,source.candidateDigest,source.preparationDigest,source.contextDigest,source.reportDigest,source.outputDigest,source.nativeProjectId,source.sourceSnapshotRevision,source.sourcePackageDigest,source.episode.id,source.episode.number,source.episode.targetSeconds,source.createdAt]);
}
export type ScreenplayLocalDraftMatch='same_source'|'different_owner'|'different_project'|'different_source';
export function screenplayLocalDraftMatch(file:ScreenplayLocalDraftFile,owner:ScreenplayLocalDraftOwner,source:ScreenplayRecordsHeader):ScreenplayLocalDraftMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  if(file.owner.projectKey!==owner.projectKey||source.tenantId!==owner.tenantId||source.projectKey!==owner.projectKey)return 'different_project';
  return source.variant==='candidate'&&screenplayLocalDraftSourceKey(file.source)===screenplayLocalDraftSourceKey(source)?'same_source':'different_source';
}
export function exportScreenplayLocalDraft(owner:ScreenplayLocalDraftOwner,source:ScreenplayRecordsHeader,editorText:string):void{
  let sourcePin:Source;
  try{sourcePin=Source.strip().parse(snapshotJson(source,65536));}
  catch(problem){throw new ScreenplayLocalDraftError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_FILE');}
  const file=captureScreenplayLocalDraftFile({schema:'camery.screenplay-local-draft/local-v1',owner,source:sourcePin,savedAt:new Date().toISOString(),editorText,authority:'local_edit_only'});
  const blob=new Blob([JSON.stringify(file,null,2)],{type:'application/json;charset=utf-8'});
  if(blob.size>SCREENPLAY_LOCAL_DRAFT_BYTES)throw new ScreenplayLocalDraftError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);
  try{const anchor=document.createElement('a');anchor.href=url;anchor.download='screenplay-local-draft.json';anchor.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
