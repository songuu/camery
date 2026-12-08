import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ScreenplayLaunchPresetSchema} from '@camery/ir/screenplay-launch';
import {ScreenplayProductionStartCommandSchema,ScreenplayProductionSourceSchema} from '@camery/ir/screenplay-production-start';
import type {ScreenplayProductionStartReceipt} from '@camery/ir/screenplay-production-start';
import {ScreenplayRulesSchema} from '@camery/script/screenplay/contracts';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';
import {productionLineageMatches,productionLineagesEqual} from '@camery/ir/production-lineage';

export const SCREENPLAY_PRODUCTION_PENDING_BYTES=262144;
const PayloadFields={tenantId:IntakeIdSchema,userId:IntakeIdSchema,projectId:IntakeIdSchema,status:z.enum(['frozen','unknown']),command:ScreenplayProductionStartCommandSchema,source:ScreenplayProductionSourceSchema,preset:ScreenplayLaunchPresetSchema};
const Payload=z.strictObject(PayloadFields).refine(value=>{
  const {command,source,preset}=value;
  return ScreenplayRulesSchema.safeParse(command.rules).success&&source.tenantId===value.tenantId&&source.projectKey===value.projectId&&source.subjectId===value.userId&&source.nativeProjectId===command.nativeProjectId&&source.snapshotRevision===command.expectedSnapshotRevision&&source.packageDigest===command.expectedPackageDigest&&source.contextDigest===command.expectedContextDigest&&source.presetDigest===command.expectedPresetDigest&&preset.digest===command.expectedPresetDigest&&source.plannedEpisodes.length===command.episodeCount&&source.plannedEpisodes[0]!.id===command.episodeId&&productionLineageMatches(command.upstream,source.upstream);
});
export type ScreenplayProductionPendingPayload=z.infer<typeof Payload>;
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const RecoveryFile=z.discriminatedUnion('schema',[
  z.strictObject({schema:z.literal('camery.screenplay-production-pending/local-v1'),...PayloadFields}),
  z.strictObject({schema:z.literal('camery.screenplay-production-pending/local-v2'),commandDigest:hash,payloadDigest:hash,...PayloadFields}),
]);
export interface ScreenplayProductionRecoveredFile{readonly payload:Readonly<ScreenplayProductionPendingPayload>;readonly fileVersion:1|2}
/** Clone data only. The pending artifact includes no client, credentials or authority callbacks. */
export function captureScreenplayProductionPending(input:unknown):Readonly<ScreenplayProductionPendingPayload>{
  const value=Payload.parse(snapshotJson(input,SCREENPLAY_PRODUCTION_PENDING_BYTES,65536));freezeScreenplayPreparation(value);return value;
}
/** The command SDK checks launch pins; also retain the source metadata the user actually froze. */
export function screenplayProductionReceiptMatches(value:Readonly<ScreenplayProductionPendingPayload>,receipt:ScreenplayProductionStartReceipt):boolean{
  return receipt.packageId===value.source.packageId&&receipt.outline.plan.id===value.source.outline.plan.id&&receipt.outline.plan.version===value.source.outline.plan.version&&receipt.outline.sourceDigest===value.source.outline.sourceDigest&&productionLineageMatches(value.command.upstream,receipt.upstream)&&productionLineagesEqual(receipt.upstream,value.source.upstream);
}
function live(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
async function digests(value:Readonly<ScreenplayProductionPendingPayload>,signal?:AbortSignal,isCurrent?:()=>boolean){
  live(signal,isCurrent);const{sourceDigest,...source}=value.source;let actual:string[];
  try{actual=await Promise.all([screenplayPreparationHash(value.command),screenplayPreparationHash(value),screenplayPreparationHash(source),screenplayPreparationHash(value.command.rules),screenplayPreparationHash(value.preset.execution)]);}catch{live(signal,isCurrent);throw new ApiError('HASH_FAILED');}live(signal,isCurrent);
  if(actual[2]!==sourceDigest||actual[3]!==value.source.rulesDigest||actual[4]!==value.preset.digest)throw new ApiError('PENDING_FILE_MISMATCH');
  return {commandDigest:actual[0]!,payloadDigest:actual[1]!};
}
/** Local integrity checks do not authenticate the file or establish that a server ever received the command. */
export async function parseScreenplayProductionPendingFile(input:Uint8Array|string,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<ScreenplayProductionRecoveredFile>{
  live(signal,isCurrent);let text:string;
  try{
    if(typeof input==='string'){if(input.length>SCREENPLAY_PRODUCTION_PENDING_BYTES||new TextEncoder().encode(input).byteLength>SCREENPLAY_PRODUCTION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');if(!input.isWellFormed())throw new Error();text=input;}
    else{if(!(input instanceof Uint8Array))throw new Error();if(input.byteLength>SCREENPLAY_PRODUCTION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);}
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('PENDING_FILE_INVALID');}
  let file:z.infer<typeof RecoveryFile>,value:Readonly<ScreenplayProductionPendingPayload>;
  try{
    file=RecoveryFile.parse(snapshotJson(JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text),SCREENPLAY_PRODUCTION_PENDING_BYTES,65536));
    value=captureScreenplayProductionPending({tenantId:file.tenantId,userId:file.userId,projectId:file.projectId,status:file.status,command:file.command,source:file.source,preset:file.preset});
  }catch{throw new ApiError('PENDING_FILE_INVALID');}
  const actual=await digests(value,signal,isCurrent);
  if(file.schema==='camery.screenplay-production-pending/local-v2'&&(file.commandDigest!==actual.commandDigest||file.payloadDigest!==actual.payloadDigest))throw new ApiError('PENDING_FILE_MISMATCH');
  // A file cannot prove that an earlier request was never sent, including a legacy file marked frozen.
  return Object.freeze({payload:captureScreenplayProductionPending({...value,status:'unknown'}),fileVersion:file.schema==='camery.screenplay-production-pending/local-v2'?2 as const:1 as const});
}
export async function exportScreenplayProductionPending(input:unknown):Promise<void>{
  const value=captureScreenplayProductionPending(input),actual=await digests(value),text=JSON.stringify({schema:'camery.screenplay-production-pending/local-v2',...actual,...value},null,2),bytes=new TextEncoder().encode(text);
  if(bytes.byteLength>SCREENPLAY_PRODUCTION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const url=URL.createObjectURL(new Blob([bytes],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`screenplay-production-${value.command.productionId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
