import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {StableId,DialogueLine,type DialogueLine as NativeLine} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {LineCommentThreadHeaderSchema} from '@camery/ir/line-comments-http';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const LINE_COMMENT_DRAFT_BYTES=65536;
const positive=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),stable=StableId.refine(value=>value.length===26);
const Owner=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type LineCommentDraftOwner=z.infer<typeof Owner>;
const Target=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('create'),nativeProjectId:stable,snapshotRevision:positive,writeVersion:positive,lineId:stable,lineVersion:positive,beatId:stable,speakerId:stable,voice:DialogueLine.shape.kind}),
  z.strictObject({kind:z.literal('thread'),header:LineCommentThreadHeaderSchema}),
]);
export type LineCommentDraftTarget=z.infer<typeof Target>;
const Snapshot=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('create'),start:z.string().max(128),end:z.string().max(128),body:z.string().max(4000)}),
  z.strictObject({kind:z.literal('thread'),reply:z.string().max(4000),reason:z.string().max(500)}),
]);
export type LineCommentDraftSnapshot=z.infer<typeof Snapshot>;
const File=z.strictObject({schema:z.literal('camery.line-comment-draft/local-v1'),owner:Owner,target:Target,snapshot:Snapshot,savedAt:z.iso.datetime({precision:3}),authority:z.literal('local_edit_only')}).refine(value=>value.target.kind===value.snapshot.kind);
export type LineCommentDraftFile=z.infer<typeof File>;
export class LineCommentDraftError extends Error{
  override readonly name='LineCommentDraftError';
  constructor(readonly code:'INPUT_LIMIT'|'INVALID_FILE'){super(`Local line comment draft failed (${code})`);}
}
function capture(input:unknown):LineCommentDraftFile{
  try{const file=File.parse(snapshotJson(input,LINE_COMMENT_DRAFT_BYTES));freezeScreenplayPreparation(file);return file;}catch(problem){throw new LineCommentDraftError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_FILE');}
}
export function lineCommentCreateTarget(snapshot:{projectId:string;snapshotRevision:number;writeVersion:number},line:NativeLine):LineCommentDraftTarget|null{
  const parsed=Target.safeParse({kind:'create',nativeProjectId:snapshot.projectId,snapshotRevision:snapshot.snapshotRevision,writeVersion:snapshot.writeVersion,lineId:line.id,lineVersion:line.version,beatId:line.beat_id,speakerId:line.speaker_id,voice:line.kind});return parsed.success?parsed.data:null;
}
export function lineCommentThreadTarget(header:z.infer<typeof LineCommentThreadHeaderSchema>):LineCommentDraftTarget|null{const parsed=Target.safeParse({kind:'thread',header});return parsed.success?parsed.data:null;}
export type LineCommentDraftMatch='same_target'|'different_owner'|'different_kind'|'different_target';
export function lineCommentDraftMatch(file:LineCommentDraftFile,owner:LineCommentDraftOwner,target:LineCommentDraftTarget):LineCommentDraftMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.projectKey!==owner.projectKey||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  if(file.target.kind!==target.kind)return 'different_kind';
  try{return JSON.stringify(file.target)===JSON.stringify(Target.parse(snapshotJson(target,32768)))?'same_target':'different_target';}catch{return 'different_target';}
}
export function readLineCommentDraft(bytes:Uint8Array):LineCommentDraftFile{
  if(bytes.byteLength>LINE_COMMENT_DRAFT_BYTES)throw new LineCommentDraftError('INPUT_LIMIT');
  let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new LineCommentDraftError('INVALID_FILE');}return capture(value);
}
export function exportLineCommentDraft(owner:LineCommentDraftOwner,target:LineCommentDraftTarget,snapshot:LineCommentDraftSnapshot):void{
  const file=capture({schema:'camery.line-comment-draft/local-v1',owner,target,snapshot,savedAt:new Date().toISOString(),authority:'local_edit_only'}),blob=new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'});
  if(blob.size>LINE_COMMENT_DRAFT_BYTES)throw new LineCommentDraftError('INPUT_LIMIT');const url=URL.createObjectURL(blob);
  try{const link=document.createElement('a');link.href=url;link.download=`line-comment-local-${target.kind}-draft.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
