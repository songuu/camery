import {z} from 'zod';
import {DirectorPlanSchema} from '@camery/ir/director-plan';
import {DirectorNativePrepareCommandSchema} from '@camery/ir/director-native-prepare';
import {directorCandidateMatches} from '@camery/ir/director-native-match';
import {WorkbenchCandidateDetailSchema} from '@camery/ir/workbench';
import {DirectorSceneContextSchema,directorSceneContextMatches} from '@camery/ir/director-scene-context';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const DIRECTOR_PENDING_BYTES=2_097_152;
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const PendingSchema=z.strictObject({schema:z.literal('camery.director-native-pending/local-v1'),scope:z.strictObject({tenantId:Id,userId:Id,projectId:Id}),actorId:DirectorPlanSchema.shape.id,context:DirectorSceneContextSchema,originalPlan:DirectorPlanSchema.nullable(),command:DirectorNativePrepareCommandSchema})
  .refine(value=>{const c=value.command,original=value.originalPlan;return value.scope.projectId===value.context.projectKey&&value.context.digest===c.contextDigest&&directorSceneContextMatches(c,value.context)&&(c.edit.kind==='create'?original===null:original?.id===c.edit.id&&original.version===c.edit.expectedVersion&&original.basedOn.scene.id===c.scene.id);},{message:'Original director command, scope and source binding'});
export type DirectorNativePending=z.infer<typeof PendingSchema>;
export function captureDirectorNativePending(input:unknown):DirectorNativePending{try{const result=PendingSchema.parse(snapshotJson(input,DIRECTOR_PENDING_BYTES,65536));freezeScreenplayPreparation(result);return result;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function readDirectorNativePending(bytes:Uint8Array):Promise<DirectorNativePending>{
  if(bytes.byteLength>DIRECTOR_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureDirectorNativePending(input),{digest,...body}=value.context;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');return value;
}
export function exportDirectorNativePending(input:DirectorNativePending){const value=captureDirectorNativePending(input),blob=new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`director-native-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
export function captureDirectorCandidate(input:unknown,entry:DirectorNativePending){try{const value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536));if(value.projectKey!==entry.scope.projectId||!directorCandidateMatches(entry.command,value,entry))throw new Error('Complete original director candidate binding');return value;}catch{throw new ApiError('BAD_RESPONSE');}}
