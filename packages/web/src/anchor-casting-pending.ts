import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {AnchorCastingCommandSchema,AnchorCastingCatalogSchema,AnchorCastingReceiptSchema,ANCHOR_CASTING_RECEIPT_BYTES,type AnchorCastingReceipt} from '@camery/ir/anchor-casting';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const CASTING_PENDING_BYTES=1_048_576,CASTING_PENDING_FILE_BYTES=2_097_152;
const fields=AnchorCastingCatalogSchema.shape;
export const CastingPendingScopeSchema=z.strictObject({tenantId:fields.tenantId,userId:fields.subjectId,projectId:fields.projectKey});
export type CastingPendingScope=z.infer<typeof CastingPendingScopeSchema>;
const Command=AnchorCastingCommandSchema.safeExtend({expectedProfileDigest:fields.digest});
const Pending=z.strictObject({schema:z.literal('camery.anchor-casting-pending/local-v1'),scope:CastingPendingScopeSchema,
  baseline:z.strictObject({nativeTenantId:fields.nativeTenantId,nativeProjectId:fields.nativeProjectId,authorId:fields.authorId,snapshotRevision:WorkbenchStateSchema.shape.snapshotRevision,writeVersion:WorkbenchStateSchema.shape.writeVersion}),
  selection:z.strictObject({deploymentDigest:fields.digest,catalogDigest:fields.digest,configurationDigest:fields.digest,workflowDigest:fields.digest}),command:Command
}).superRefine((value,ctx)=>{if(value.command.expectedProjectId!==value.baseline.nativeProjectId||value.command.expectedSnapshotRevision!==value.baseline.snapshotRevision||value.command.expectedWriteVersion!==value.baseline.writeVersion||value.command.expectedProfileDigest!==value.selection.configurationDigest)ctx.addIssue({code:'custom',message:'Original casting command, configuration and baseline binding'});});
export type CastingPending=z.infer<typeof Pending>;
export function captureCastingPending(input:unknown):CastingPending{
  try{const value=Pending.parse(snapshotJson(input,CASTING_PENDING_BYTES,512));freezeScreenplayPreparation(value);return value;}
  catch(error){throw new ApiError(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
export function sameCastingScope(left:CastingPendingScope,right:CastingPendingScope|null):boolean{return !!right&&left.tenantId===right.tenantId&&left.userId===right.userId&&left.projectId===right.projectId;}
export function readCastingPending(bytes:Uint8Array):CastingPending{
  if(bytes.byteLength>CASTING_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let value:unknown;
  try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureCastingPending(value);
}
export function exportCastingPending(input:CastingPending):void{
  const entry=captureCastingPending(input),blob=new Blob([JSON.stringify(entry)],{type:'application/json;charset=utf-8'});if(blob.size>CASTING_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`anchor-casting-${entry.command.preparationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
export async function captureCastingReceipt(input:unknown,entry:CastingPending):Promise<AnchorCastingReceipt>{
  let value:AnchorCastingReceipt;
  try{value=AnchorCastingReceiptSchema.parse(snapshotJson(input,ANCHOR_CASTING_RECEIPT_BYTES,512));}catch{throw new ApiError('BAD_RESPONSE');}
  const p=value.preparation,c=entry.command,{digest,...body}=p;
  if((c.appearance===undefined)!==(p.source.appearance===undefined)||c.appearance&&p.source.appearance&&(c.appearance.id!==p.source.appearance.id||c.appearance.version!==p.source.appearance.version))throw new ApiError('BAD_RESPONSE');
  if(p.tenantId!==entry.scope.tenantId||p.subjectId!==entry.scope.userId||p.projectKey!==entry.scope.projectId||p.authorId!==entry.baseline.authorId||p.preparationId!==c.preparationId||p.source.nativeTenantId!==entry.baseline.nativeTenantId||p.source.projectId!==entry.baseline.nativeProjectId||p.source.snapshotRevision!==entry.baseline.snapshotRevision||p.source.writeVersion!==entry.baseline.writeVersion||p.profile.id!==c.profileId||p.profile.workflowDigest!==entry.selection.workflowDigest||JSON.stringify(p.profile.mode)!==JSON.stringify(c.mode)||JSON.stringify(p.source.target)!==JSON.stringify(c.target)||JSON.stringify(p.source.retainedSources)!==JSON.stringify(c.retainedSources??[])||JSON.stringify(p.budgetCap)!==JSON.stringify(c.budgetCap)||JSON.stringify(p.resolution)!==JSON.stringify(c.resolution)||p.aspectRatio!==c.aspectRatio||p.candidates.length!==c.candidateIds.length||p.candidates.some((row,index)=>row.id!==c.candidateIds[index]||row.index!==index||row.seed!==c.seeds[index]||row.callKey!==`${c.preparationId}-candidate-${index}`))throw new ApiError('BAD_RESPONSE');
  try{if(p.commandDigest!==await screenplayPreparationHash(c)||digest!==await screenplayPreparationHash(body))throw new ApiError('BAD_RESPONSE');}catch(error){if(error instanceof ApiError)throw error;throw new ApiError('HASH_FAILED');}
  freezeScreenplayPreparation(value);return value;
}
/** Major currency units are user input. Convert exactly once, retaining zero as an explicit budget rather than a price guess. */
export function castingBudgetMicros(input:string):string{
  if(!/^(0|[1-9][0-9]{0,119})(?:\.[0-9]{1,6})?$(?![\s\S])/.test(input))throw new ApiError('INVALID_REQUEST');const [whole,fraction='']=input.split('.');return (BigInt(whole!)*1_000_000n+BigInt(fraction.padEnd(6,'0'))).toString();
}
export function castingSeeds(input:string):number[]{
  const values=input.split(/[\s,]+/).filter(Boolean);if(values.length<1||values.length>8||values.some(value=>!/^\d{1,10}$(?![\s\S])/.test(value)))throw new ApiError('INVALID_REQUEST');
  const seeds=values.map(Number);if(seeds.some(value=>!Number.isSafeInteger(value)||value>4_294_967_295)||new Set(seeds).size!==seeds.length)throw new ApiError('INVALID_REQUEST');return seeds;
}
