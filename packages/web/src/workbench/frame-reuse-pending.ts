import {z} from 'zod';
import {AdoptedFrameReuseCommandSchema,ADOPTED_FRAME_REUSE_COMMAND_BYTES} from '@camery/ir/adopted-frame-reuse';
import {WorkbenchDraftOwnerSchema} from '@camery/ir/workbench-author-types';
import {snapshotJson} from '@camery/methods/json';
import {freezeScreenplayPreparation} from '../screenplay-prepare-pending.js';
import {ApiError} from '../api.js';

export const FRAME_REUSE_PENDING_BYTES=32768;
const Pending=z.strictObject({schema:z.literal('camery.adopted-frame-reuse/local-v1'),scope:WorkbenchDraftOwnerSchema,command:AdoptedFrameReuseCommandSchema});
export type FrameReusePending=z.infer<typeof Pending>;
export function captureFrameReusePending(input:unknown){try{const value=Pending.parse(snapshotJson(input,FRAME_REUSE_PENDING_BYTES,32768));if(new TextEncoder().encode(JSON.stringify(value.command)).byteLength>ADOPTED_FRAME_REUSE_COMMAND_BYTES)throw new Error();freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function readFrameReusePending(file:File){if(file.size>FRAME_REUSE_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>FRAME_REUSE_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureFrameReusePending(input);}
export function exportFrameReusePending(input:FrameReusePending){const value=captureFrameReusePending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='frame-reuse-'+value.command.applicationId+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
