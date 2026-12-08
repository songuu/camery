import {z} from 'zod';
import {GenerationScopeSchema} from '@camery/ir/integration-generation';
import {GenerationPublicationCommandSchema} from '@camery/ir/generation-publication';
import {snapshotJson} from '@camery/methods/json';
import {freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {ApiError} from '../../api.js';

export const GENERATION_PUBLICATION_PENDING_BYTES=32768;
const Pending=z.strictObject({schema:z.literal('camery.generation-publication/local-v1'),scope:GenerationScopeSchema,command:GenerationPublicationCommandSchema});
export type GenerationPublicationPending=z.infer<typeof Pending>;
export function captureGenerationPublicationPending(input:unknown){try{const value=Pending.parse(snapshotJson(input,GENERATION_PUBLICATION_PENDING_BYTES,65536));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function readGenerationPublicationPending(file:File){if(file.size>GENERATION_PUBLICATION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>GENERATION_PUBLICATION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureGenerationPublicationPending(input);}
export function exportGenerationPublicationPending(input:GenerationPublicationPending){const value=captureGenerationPublicationPending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download='generation-publication-'+value.command.applicationId+'.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
