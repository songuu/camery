import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {AnchorCastingReceiptSchema,type AnchorCastingReceipt} from '@camery/ir/anchor-casting';
import {AnchorCastingLaunchCommandSchema,AnchorCastingLaunchReceiptSchema,ANCHOR_CASTING_LAUNCH_BYTES,type AnchorCastingLaunchReceipt,type AnchorCastingLaunchCommand} from '@camery/ir/anchor-casting-launch';
import {ApiError} from './api.js';
import {captureCastingPending,captureCastingReceipt,readCastingPending,type CastingPending} from './anchor-casting-pending.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const CASTING_LAUNCH_PENDING_BYTES=3_145_728,CASTING_LAUNCH_PENDING_FILE_BYTES=4_194_304;
const Pending=z.strictObject({schema:z.literal('camery.anchor-casting-launch-pending/local-v1'),preparation:z.unknown(),saved:AnchorCastingReceiptSchema,command:AnchorCastingLaunchCommandSchema});
export type CastingLaunchPending={schema:'camery.anchor-casting-launch-pending/local-v1';preparation:CastingPending;saved:AnchorCastingReceipt;command:AnchorCastingLaunchCommand};

/** Complete original preparation + original startup request. Imported content is never itself proof of a server commit. */
export async function captureCastingLaunchPending(input:unknown):Promise<CastingLaunchPending>{
  let raw:z.infer<typeof Pending>;
  try{raw=Pending.parse(snapshotJson(input,CASTING_LAUNCH_PENDING_BYTES,1024));}catch(error){throw new ApiError(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
  const preparation=captureCastingPending(raw.preparation),saved=await captureCastingReceipt(raw.saved,preparation),command=raw.command;
  if(command.preparationId!==preparation.command.preparationId||command.expectedRecordDigest!==saved.recordDigest||command.expectedPreparationDigest!==saved.preparation.digest)throw new ApiError('INVALID_REQUEST');
  const value={schema:'camery.anchor-casting-launch-pending/local-v1' as const,preparation,saved,command};freezeScreenplayPreparation(value);return value;
}
export async function readCastingRecovery(bytes:Uint8Array):Promise<{entry:CastingPending;launch:CastingLaunchPending|null}>{
  if(bytes.byteLength>CASTING_LAUNCH_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let raw:unknown;
  try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  if(raw!==null&&typeof raw==='object'&&!Array.isArray(raw)&&'schema' in raw&&raw.schema==='camery.anchor-casting-launch-pending/local-v1'){const launch=await captureCastingLaunchPending(raw);return {entry:launch.preparation,launch};}
  return {entry:readCastingPending(bytes),launch:null};
}
export async function exportCastingLaunchPending(input:CastingLaunchPending):Promise<void>{
  const value=await captureCastingLaunchPending(input),blob=new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'});if(blob.size>CASTING_LAUNCH_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`anchor-casting-launch-${value.command.launchId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
export function castingLaunchReady(saved:AnchorCastingReceipt):boolean{
  const p=saved.preparation,c=p.cost;
  return c.status==='estimated'&&c.verification!=='unverified'&&c.currency!==null&&c.unitMicros!==null&&c.totalMicros!==null&&c.currency===p.budgetCap.currency&&BigInt(c.unitMicros)*BigInt(p.candidates.length)===BigInt(c.totalMicros)&&BigInt(c.totalMicros)<=BigInt(p.budgetCap.maximumMicros)&&BigInt(c.totalMicros)<=BigInt(Number.MAX_SAFE_INTEGER)&&p.blockers.every(code=>code==='REFERENCE_TRANSFER_REQUIRED');
}
export async function captureCastingLaunchReceipt(input:unknown,entryInput:CastingPending,savedInput:AnchorCastingReceipt,commandInput?:AnchorCastingLaunchCommand):Promise<AnchorCastingLaunchReceipt>{
  let value:AnchorCastingLaunchReceipt,expected:AnchorCastingLaunchCommand|undefined;
  try{value=AnchorCastingLaunchReceiptSchema.parse(snapshotJson(input,ANCHOR_CASTING_LAUNCH_BYTES,1024));expected=commandInput===undefined?undefined:AnchorCastingLaunchCommandSchema.parse(snapshotJson(commandInput,8192,32));}catch{throw new ApiError('BAD_RESPONSE');}
  const entry=captureCastingPending(entryInput),saved=await captureCastingReceipt(savedInput,entry),r=value.reference,p=saved.preparation,{digest,...body}=value;
  if(value.tenantId!==entry.scope.tenantId||value.projectKey!==entry.scope.projectId||value.subjectId!==entry.scope.userId||value.authorId!==entry.baseline.authorId||r.tenantId!==entry.scope.tenantId||r.projectKey!==entry.scope.projectId||r.subjectId!==entry.scope.userId||r.authorId!==entry.baseline.authorId||r.nativeTenantId!==entry.baseline.nativeTenantId||r.nativeProjectId!==entry.baseline.nativeProjectId||r.preparationId!==p.preparationId||r.recordDigest!==saved.recordDigest||r.preparationDigest!==p.digest||r.launchId!==value.command.launchId||value.command.preparationId!==p.preparationId||value.command.expectedRecordDigest!==saved.recordDigest||value.command.expectedPreparationDigest!==p.digest||expected!==undefined&&JSON.stringify(value.command)!==JSON.stringify(expected)||!castingLaunchReady(saved)||value.budget.currency!==p.cost.currency||value.budget.reservedMicros!==p.cost.totalMicros||value.budget.maxSteps!==p.candidates.length)throw new ApiError('BAD_RESPONSE');
  try{
    const taskDigest=await screenplayPreparationHash({tenantId:r.tenantId,projectKey:r.projectKey,preparationId:r.preparationId}),taskId='anchor-casting-'+taskDigest,allocationDigest=await screenplayPreparationHash({tenantId:r.tenantId,taskId,recordDigest:r.recordDigest});
    if(digest!==await screenplayPreparationHash(body)||value.commandDigest!==await screenplayPreparationHash(value.command)||value.task.id!==taskId||value.budget.allocationId!=='anchor-casting-'+allocationDigest)throw new ApiError('BAD_RESPONSE');
  }catch(error){if(error instanceof ApiError)throw error;throw new ApiError('HASH_FAILED');}
  freezeScreenplayPreparation(value);return value;
}
