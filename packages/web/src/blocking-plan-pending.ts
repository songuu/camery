import {z} from 'zod';
import {BlockingPlanSchema} from '@camery/ir/blocking-plan';
import {BlockingNativePrepareCommandSchema} from '@camery/ir/blocking-native-prepare';
import {blockingCandidateMatches} from '@camery/ir/blocking-native-match';
import {WorkbenchCandidateDetailSchema} from '@camery/ir/workbench';
import {BlockingContextSchema,blockingContextMatches,createBlockingPlan} from '@camery/ir/blocking-context';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const BLOCKING_PENDING_BYTES=3_145_728;
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const PendingSchema=z.strictObject({schema:z.literal('camery.blocking-native-pending/local-v1'),scope:z.strictObject({tenantId:Id,userId:Id,projectId:Id}),actorId:BlockingPlanSchema.shape.id,context:BlockingContextSchema,originalPlan:BlockingPlanSchema.nullable(),command:BlockingNativePrepareCommandSchema})
  .refine(value=>{const c=value.command,original=value.originalPlan;return value.scope.projectId===value.context.projectKey&&value.context.digest===c.contextDigest&&blockingContextMatches(c,value.context)&&(c.edit.kind==='create'?original===null:original?.id===c.edit.id&&original.version===c.edit.expectedVersion&&original.basedOn.scene.id===c.scene.id);},{message:'Complete original blocking command and source binding'});
export type BlockingNativePending=z.infer<typeof PendingSchema>;
export function captureBlockingNativePending(input:unknown):BlockingNativePending{
  try{const result=PendingSchema.parse(snapshotJson(input,BLOCKING_PENDING_BYTES,65536));createBlockingPlan({id:result.command.edit.id,context:result.context,layout:result.command.edit.layout});freezeScreenplayPreparation(result);return result;}catch{throw new ApiError('INVALID_REQUEST');}
}
export async function readBlockingNativePending(bytes:Uint8Array):Promise<BlockingNativePending>{
  if(bytes.byteLength>BLOCKING_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureBlockingNativePending(input),{digest,...body}=value.context;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');return value;
}
export function exportBlockingNativePending(input:BlockingNativePending):void{
  const value=captureBlockingNativePending(input),blob=new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`blocking-native-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
export function captureBlockingCandidate(input:unknown,entry:BlockingNativePending){try{const value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536));if(value.projectKey!==entry.scope.projectId||!blockingCandidateMatches(entry.command,value,entry))throw new Error('Complete original blocking candidate binding');return value;}catch{throw new ApiError('BAD_RESPONSE');}}
