import {z} from 'zod';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {BlockingPlanSchema,BLOCKING_PLAN_BYTES} from '@camery/ir/blocking-plan';
import {ShotBlockingQuerySchema,ShotBlockingContextSchema,shotBlockingContextMatches,SHOT_BLOCKING_CONTEXT_BYTES} from '@camery/ir/shot-blocking-context';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const SHOT_CAMERA_DRAFT_BYTES=5_242_880;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Scope=z.tuple([Key,Key,Key]);
const Id=ShotBlockingQuerySchema.shape.cameraId,Selection=z.union([z.literal(''),Id]);
// Keep the original v1 file shape, including its canonical serialized scope and unfinished reason text.
const ScopeString=z.string().max(1024).refine(value=>{try{const parsed=Scope.safeParse(JSON.parse(value));return parsed.success&&JSON.stringify(parsed.data)===value;}catch{return false;}});
export const ShotCameraFieldsSchema=z.strictObject({mode:z.enum(['','automatic','explicit','none']),viewId:Selection,reason:z.string().max(1000)});
const Draft=z.strictObject({schema:z.literal('camery.shot-camera-draft/local-v1'),scope:ScopeString,head:WorkbenchStateSchema,shot:ShotBlockingQuerySchema.shape.shot,sceneId:Id,plan:BlockingPlanSchema,cameraId:Selection,context:ShotBlockingContextSchema.nullable(),...ShotCameraFieldsSchema.shape})
  .refine(value=>{
    const [, ,projectId]=Scope.parse(JSON.parse(value.scope)),h=value.head,p=value.plan,c=value.context;
    if(h.projectKey!==projectId||h.schemaVersion!=='0.9.0-draft'||p.basedOn.projectId!==h.projectId||p.basedOn.scene.id!==value.sceneId||p.basedOn.snapshotRevision>h.snapshotRevision||value.cameraId!==''&&!p.layout.cameras.some(row=>row.id===value.cameraId))return false;
    if(!c)return value.mode===''&&value.viewId==='';
    return value.cameraId!==''&&c.projectKey===projectId&&c.shot.scene_id===value.sceneId&&jsonEqual(c.plan,p)&&shotBlockingContextMatches({expectedProjectId:h.projectId,expectedSnapshotRevision:h.snapshotRevision,expectedWriteVersion:h.writeVersion,shot:value.shot,plan:{id:p.id,version:p.version},cameraId:value.cameraId},c)&&(value.viewId===''||value.mode==='explicit'&&c.candidates.some(row=>row.id===value.viewId));
  },{message:'Complete original shot, layout, camera, scope and context binding'});
export type ShotCameraLocalDraft=z.infer<typeof Draft>;
export type ShotCameraDraftStage=Omit<ShotCameraLocalDraft,'schema'>;

/** Unfinished local selection only; eligibility and the actual adopted source are still read before preparing a candidate. */
export function captureShotCameraDraft(input:unknown):ShotCameraLocalDraft{
  try{const value=Draft.parse(snapshotJson(input,SHOT_CAMERA_DRAFT_BYTES,65536));snapshotJson(value.head,32768,128);snapshotJson(value.plan,BLOCKING_PLAN_BYTES,65536);if(value.context)snapshotJson(value.context,SHOT_BLOCKING_CONTEXT_BYTES,65536);freezeScreenplayPreparation(value);return value;}
  catch(problem){throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
export function captureShotCameraStage(input:ShotCameraDraftStage):ShotCameraDraftStage{const {schema:_,...stage}=captureShotCameraDraft({schema:'camery.shot-camera-draft/local-v1',...input});return stage;}
export async function readShotCameraDraft(bytes:Uint8Array):Promise<ShotCameraLocalDraft>{
  if(bytes.byteLength>SHOT_CAMERA_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  const value=captureShotCameraDraft(input);if(value.context){const {digest,...body}=value.context;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');}return value;
}
export function exportShotCameraDraft(stage:ShotCameraDraftStage){
  const value=captureShotCameraDraft({schema:'camery.shot-camera-draft/local-v1',...stage}),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`shot-camera-draft-${value.shot.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
