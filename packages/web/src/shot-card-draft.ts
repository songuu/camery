import {z} from 'zod';
import {ShotCardSchema,ShotCardPackPinSchema,ShotCardSearchQuerySchema} from '@camery/ir/shot-cards';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const SHOT_CARD_DRAFT_BYTES=131072;
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Draft=z.strictObject({schema:z.literal('camery.shot-card-choice/local-v1'),scope:z.strictObject({tenantId:Id,userId:Id,projectId:Id}),pack:ShotCardPackPinSchema,card:ShotCardSchema,sourceQuery:ShotCardSearchQuerySchema,reason:z.string().max(2000).refine(value=>value.isWellFormed()&&!value.includes('\0'))})
  .refine(value=>value.sourceQuery.pack===null||value.sourceQuery.pack.id===value.pack.id&&value.sourceQuery.pack.version===value.pack.version&&value.sourceQuery.pack.digest===value.pack.digest,{message:'Original local shot card release binding'});
export type ShotCardDraft=z.infer<typeof Draft>;
export function captureShotCardDraft(input:unknown):ShotCardDraft{
  try{const value=Draft.parse(snapshotJson(input,SHOT_CARD_DRAFT_BYTES,1024));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export async function readShotCardDraft(bytes:Uint8Array):Promise<ShotCardDraft>{
  if(bytes.byteLength>SHOT_CARD_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureShotCardDraft(value);
}
export function exportShotCardDraft(input:ShotCardDraft):void{
  const value=captureShotCardDraft(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`shot-card-${value.card.id}-${value.pack.version}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
