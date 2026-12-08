import {z} from 'zod';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {ShotBlockingQuerySchema,ShotBlockingContextSchema,shotBlockingContextMatches} from '@camery/ir/shot-blocking-context';
import {ShotBlockingPrepareCommandSchema} from '@camery/ir/shot-blocking-prepare';
import {blockingFactsFromContext} from '@camery/ir/blocking-context';
import {chooseShotBlockingReference} from '@camery/ir/shot-blocking-source';
import {WorkbenchCandidateDetailSchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const SHOT_CAMERA_PENDING_BYTES=5_242_880;
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const PendingSchema=z.strictObject({schema:z.literal('camery.shot-camera-pending/local-v1'),scope:z.strictObject({tenantId:Id,userId:Id,projectId:Id}),actorId:ShotBlockingQuerySchema.shape.cameraId,context:ShotBlockingContextSchema,command:ShotBlockingPrepareCommandSchema})
  .refine(value=>value.scope.projectId===value.context.projectKey&&value.context.digest===value.command.contextDigest&&shotBlockingContextMatches(value.command,value.context),{message:'Original shot camera source, query and scope binding'});
export type ShotCameraPending=z.infer<typeof PendingSchema>;
export function captureShotCameraPending(input:unknown):ShotCameraPending{
  try{const value=PendingSchema.parse(snapshotJson(input,SHOT_CAMERA_PENDING_BYTES,65536));chooseShotBlockingReference(value.context.plan,blockingFactsFromContext(value.context.blockingSource),value.command.cameraId,value.command.choice);freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export async function readShotCameraPending(bytes:Uint8Array):Promise<ShotCameraPending>{
  if(bytes.byteLength>SHOT_CAMERA_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureShotCameraPending(input),{digest,...body}=value.context;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');return value;
}
export function exportShotCameraPending(input:ShotCameraPending):void{
  const value=captureShotCameraPending(input),blob=new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`shot-camera-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
/** A restored ACK must represent the complete original two-field update, including the original automatic view. */
export function captureShotCameraCandidate(input:unknown,entry:ShotCameraPending):WorkbenchCandidateDetail{
  try{const value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536)),c=entry.command,operation=value.operations?.[0],difference=value.differences.find(row=>row.collection==='shots'&&row.id===c.shot.id);
    if(value.projectKey!==entry.scope.projectId||value.authorKey!==entry.scope.userId||value.authorId!==entry.actorId||!value.managed||value.applicationId!==c.applicationId||value.source.kind!=='manual'||value.scope.kind!=='project'||value.scope.id!==c.expectedProjectId||value.baseRevision!==c.expectedSnapshotRevision||value.baseWriteVersion!==c.expectedWriteVersion||value.operations?.length!==1||operation?.kind!=='update'||operation.collection!=='shots'||operation.target!==c.shot.id)throw new ApiError('BAD_RESPONSE');
    if(!difference){if(value.status==='candidate'||value.status==='adopted')throw new ApiError('BAD_RESPONSE');return value;}
    const reference=chooseShotBlockingReference(entry.context.plan,blockingFactsFromContext(entry.context.blockingSource),c.cameraId,c.choice),expected=NativeShotSchema.parse({...entry.context.shot,version:c.shot.version+1,camera_placement_id:c.cameraId,blocking:{plan:c.plan,reference}}),actual=NativeShotSchema.parse(difference.after);
    if(JSON.stringify(actual)!==JSON.stringify(expected))throw new ApiError('BAD_RESPONSE');return value;
  }catch{throw new ApiError('BAD_RESPONSE');}
}
