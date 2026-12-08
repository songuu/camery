import {z} from 'zod';
import {GenerationScopeSchema} from '@camery/ir/integration-generation';
import {GenerationRecoveryCommandSchema,GenerationRecoveryIntentSchema,GenerationRecoveryReceiptSchema,GENERATION_RECOVERY_COMMAND_BYTES,GENERATION_RECOVERY_RESULT_BYTES,type GenerationRecoveryIntent,type GenerationRecoveryReceipt} from '@camery/ir/generation-recovery';
import {WorkbenchDraftKeySchema} from '@camery/ir/workbench-author-types';
import {snapshotJson} from '@camery/methods/json';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError} from '../../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';

export const GENERATION_RECOVERY_FILE_BYTES=GENERATION_RECOVERY_COMMAND_BYTES+8192;
const Pending=z.strictObject({schema:z.literal('camery.generation-recovery/local-v1'),scope:GenerationScopeSchema,key:WorkbenchDraftKeySchema,command:GenerationRecoveryCommandSchema});
export type GenerationRecoveryPending=z.infer<typeof Pending>;
export function captureGenerationRecoveryPending(input:unknown){try{const value=Pending.parse(snapshotJson(input,GENERATION_RECOVERY_FILE_BYTES,65536));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function checkGenerationRecoveryRecord<T extends GenerationRecoveryIntent|GenerationRecoveryReceipt>(record:T,pending?:GenerationRecoveryPending){
  try{const value=('result' in record?GenerationRecoveryReceiptSchema:GenerationRecoveryIntentSchema).parse(snapshotJson(record,GENERATION_RECOVERY_RESULT_BYTES,65536));if(value.commandDigest!==await screenplayPreparationHash({scope:value.scope,command:value.command})||pending&&(!jsonEqual(value.scope,pending.scope)||value.key!==pending.key||!jsonEqual(value.command,pending.command))||value.command.action==='resume_archive'&&value.kind!=='archive'||value.command.action==='reconcile'&&value.kind==='archive')throw new Error();
    if('result' in value&&(value.kind==='recorded_submission'&&value.result!=='submission_reconciled'||value.kind==='recorded_observation'&&value.result!=='observation_resume_requested'||value.kind==='archive'&&!['archive_resume_requested','already_archived'].includes(value.result)))throw new Error();freezeScreenplayPreparation(value);return value as T;
  }catch{throw new ApiError('BAD_RESPONSE');}
}
export async function readGenerationRecoveryPending(file:File){if(file.size>GENERATION_RECOVERY_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>GENERATION_RECOVERY_FILE_BYTES)throw new ApiError('INPUT_LIMIT');try{return captureGenerationRecoveryPending(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('INVALID_REQUEST');}}
export function exportGenerationRecoveryPending(value:GenerationRecoveryPending){const captured=captureGenerationRecoveryPending(value),url=URL.createObjectURL(new Blob([JSON.stringify(captured)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='generation-recovery-'+captured.command.generationId+'-'+captured.key+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
