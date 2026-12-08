import {AdoptedFrameHandoffSchema,ADOPTED_FRAME_RECEIPT_BYTES,type AdoptedFrameHandoff} from '@camery/ir/adopted-frame-media';
import {snapshotJson} from '@camery/methods/json';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../screenplay-prepare-pending.js';
import {ApiError} from '../api.js';

export const ADOPTED_FRAME_HANDOFF_BYTES=8192;
export async function captureAdoptedFrameHandoff(input:unknown):Promise<AdoptedFrameHandoff>{
  let value:AdoptedFrameHandoff;try{value=AdoptedFrameHandoffSchema.parse(snapshotJson(input,ADOPTED_FRAME_HANDOFF_BYTES,8192));}catch{throw new ApiError('INVALID_REQUEST');}const {digest,...body}=value.receipt,c=body.command;
  if(new TextEncoder().encode(JSON.stringify(value.receipt)).byteLength>ADOPTED_FRAME_RECEIPT_BYTES||body.target.projectId!==c.expectedProjectId||body.image.mime!==c.mime||digest!==await screenplayPreparationHash(body))throw new ApiError('BAD_RESPONSE');freezeScreenplayPreparation(value);return value;
}
export async function readAdoptedFrameHandoff(file:File){if(file.size>ADOPTED_FRAME_HANDOFF_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>ADOPTED_FRAME_HANDOFF_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureAdoptedFrameHandoff(input);}
export function exportAdoptedFrameHandoff(input:AdoptedFrameHandoff){const value=AdoptedFrameHandoffSchema.parse(snapshotJson(input,ADOPTED_FRAME_HANDOFF_BYTES,8192)),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='adopted-frame-'+value.receipt.command.panel.id+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
