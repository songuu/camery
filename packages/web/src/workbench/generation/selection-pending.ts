import {z} from 'zod';
import {GenerationScopeSchema} from '@camery/ir/integration-generation';
import {GenerationSelectionCommandSchema} from '@camery/ir/generation-media';
import {WorkbenchDraftKeySchema} from '@camery/ir/workbench-author-types';
import {snapshotJson} from '@camery/methods/json';
import {freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {ApiError} from '../../api.js';

export const GENERATION_CHOICE_PENDING_BYTES=16384;
const Pending=z.strictObject({schema:z.literal('camery.generation-choice/local-v1'),scope:GenerationScopeSchema,key:WorkbenchDraftKeySchema,command:GenerationSelectionCommandSchema});
export type GenerationChoicePending=z.infer<typeof Pending>;
export function captureGenerationChoicePending(input:unknown){try{const value=Pending.parse(snapshotJson(input,GENERATION_CHOICE_PENDING_BYTES,65536));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function readGenerationChoicePending(file:File){if(file.size>GENERATION_CHOICE_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>GENERATION_CHOICE_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let raw:unknown;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureGenerationChoicePending(raw);}
export function exportGenerationChoicePending(input:GenerationChoicePending){const value=captureGenerationChoicePending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='generation-choice-'+value.command.candidateId+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
