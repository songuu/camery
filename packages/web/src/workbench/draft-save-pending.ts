import {z} from 'zod';
import {StableId} from '@camery/ir';
import {WorkbenchDraftPutSchema,WorkbenchDraftKeySchema,WORKBENCH_DRAFT_COMMAND_BYTES} from '@camery/ir/workbench-draft';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from '../api.js';
import {freezeScreenplayPreparation} from '../screenplay-prepare-pending.js';

export const WORKBENCH_SAVE_PENDING_BYTES=WORKBENCH_DRAFT_COMMAND_BYTES+8192;
const Scope=z.strictObject({tenantId:WorkbenchDraftKeySchema,userId:WorkbenchDraftKeySchema,projectId:WorkbenchDraftKeySchema});
const Pending=z.strictObject({schema:z.literal('camery.workbench-save-pending/local-v1'),scope:Scope,draftId:StableId,requestKey:WorkbenchDraftKeySchema,command:WorkbenchDraftPutSchema});
export type WorkbenchSavePending=z.infer<typeof Pending>;
export function captureWorkbenchSavePending(input:unknown){try{const value=Pending.parse(snapshotJson(input,WORKBENCH_SAVE_PENDING_BYTES,65536));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function readWorkbenchSavePending(bytes:Uint8Array){if(bytes.byteLength>WORKBENCH_SAVE_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureWorkbenchSavePending(input);}
export function exportWorkbenchSavePending(input:WorkbenchSavePending){const value=captureWorkbenchSavePending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`workbench-save-${value.requestKey}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
