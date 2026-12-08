import {z} from 'zod';
import {WorkbenchGenerationLinkCommandSchema,WORKBENCH_GENERATION_LINK_COMMAND_BYTES} from '@camery/ir/workbench-generation-link';
import {WorkbenchDraftTargetSchema} from '@camery/ir/workbench-author-types';
import {FrameGenerationScopeSchema} from './draft.js';
import {snapshotJson} from '@camery/methods/json';
import {freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {ApiError} from '../../api.js';

export const FRAME_GENERATION_LINK_PENDING_BYTES=WORKBENCH_GENERATION_LINK_COMMAND_BYTES+8192;
const Pending=z.strictObject({schema:z.literal('camery.frame-generation-link/local-v1'),scope:FrameGenerationScopeSchema,target:WorkbenchDraftTargetSchema,command:WorkbenchGenerationLinkCommandSchema}).refine(value=>value.target.projectId===value.command.query.expectedProjectId);
export type FrameGenerationLinkPending=z.infer<typeof Pending>;
export function captureFrameGenerationLinkPending(input:unknown){try{const value=Pending.parse(snapshotJson(input,FRAME_GENERATION_LINK_PENDING_BYTES,65536));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function readFrameGenerationLinkPending(file:File){if(file.size>FRAME_GENERATION_LINK_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>FRAME_GENERATION_LINK_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let raw:unknown;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureFrameGenerationLinkPending(raw);}
export function exportFrameGenerationLinkPending(input:FrameGenerationLinkPending){const value=captureFrameGenerationLinkPending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download='frame-generation-link-'+value.command.linkId+'.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
