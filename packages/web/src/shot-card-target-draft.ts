import {z} from 'zod';
import {ShotCardContextSchema,shotCardContextMatches,SHOT_CARD_CONTEXT_BYTES} from '@camery/ir/shot-card-context';
import {ShotCardSelectionSchema,shotCardIdentity} from '@camery/ir/shot-card-selection';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const SHOT_CARD_TARGET_DRAFT_BYTES=1_048_576;
const schema='camery.shot-card-target-draft/local-v1' as const;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
// A reason can still be unfinished; only fixing the native command requires a completed selection.
const RawReason=z.string().max(2000);
const RawSelections=z.array(ShotCardSelectionSchema.extend({reason:RawReason})).max(16)
  .refine(values=>new Set(values.map(shotCardIdentity)).size===values.length);
const Stage=z.strictObject({scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),head:WorkbenchStateSchema,context:ShotCardContextSchema,selections:RawSelections})
  .refine(value=>value.scope.projectId===value.head.projectKey&&value.context.projectKey===value.scope.projectId&&value.head.schemaVersion==='0.9.0-draft'&&shotCardContextMatches({expectedProjectId:value.head.projectId,expectedSnapshotRevision:value.head.snapshotRevision,expectedWriteVersion:value.head.writeVersion,shot:{id:value.context.shot.id,version:value.context.shot.version}},value.context),{message:'Original local scope, workbench head and complete shot card context'});
const Draft=z.strictObject({schema:z.literal(schema),stage:Stage});
export type ShotCardTargetStage=z.infer<typeof Stage>;
type Budget={total:number};
const captures=new WeakMap<ShotCardTargetStage,Budget>();
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).byteLength;
function boundary(problem:unknown):never{if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
function captured(stage:ShotCardTargetStage){
  snapshotJson(stage.head,32768,128);snapshotJson(stage.context,SHOT_CARD_CONTEXT_BYTES,65536);
  const total=bytes({schema,stage});if(total>SHOT_CARD_TARGET_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');
  freezeScreenplayPreparation(stage);captures.set(stage,{total});return stage;
}
export function captureShotCardTargetStage(input:unknown):ShotCardTargetStage{
  try{if(input!==null&&typeof input==='object'&&captures.has(input as ShotCardTargetStage))return input as ShotCardTargetStage;return captured(Stage.parse(snapshotJson(input,SHOT_CARD_TARGET_DRAFT_BYTES,65536)));}catch(problem){return boundary(problem);}
}
export function captureShotCardTargetDraft(input:unknown){
  try{const value=Draft.parse(snapshotJson(input,SHOT_CARD_TARGET_DRAFT_BYTES,65536));return {schema,stage:captured(value.stage)};}catch(problem){return boundary(problem);}
}
export async function readShotCardTargetDraft(data:Uint8Array){
  if(data.byteLength>SHOT_CARD_TARGET_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;
  try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));}catch{throw new ApiError('INVALID_REQUEST');}
  const value=captureShotCardTargetDraft(input),{digest,...body}=value.stage.context;let actual:string;
  try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');return value;
}
export function replaceShotCardReason(input:ShotCardTargetStage,index:number,text:string):ShotCardTargetStage{
  try{
    const stage=captureShotCardTargetStage(input),original=stage.selections[index];if(!Number.isInteger(index)||!original)throw new ApiError('INVALID_REQUEST');
    const reason=RawReason.parse(text),total=captures.get(stage)!.total-bytes(original.reason)+bytes(reason);if(total>SHOT_CARD_TARGET_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');
    // The original source and every other selection are already frozen; spend only the changed string delta.
    const selection=Object.freeze({...original,reason}),selections=stage.selections.map((row,at)=>at===index?selection:row);Object.freeze(selections);
    const next=Object.freeze({...stage,selections});captures.set(next,{total});return next;
  }catch(problem){return boundary(problem);}
}
export function exportShotCardTargetDraft(input:ShotCardTargetStage){
  const stage=captureShotCardTargetStage(input),url=URL.createObjectURL(new Blob([JSON.stringify({schema,stage})],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download='shot-card-target-draft.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
