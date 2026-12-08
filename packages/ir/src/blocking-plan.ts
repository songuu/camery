import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {DirectorPlanHashSchema,DirectorSceneQuerySchema} from './director-plan.js';

export const BLOCKING_CONTEXT_BYTES=2_097_152,BLOCKING_PLAN_BYTES=524_288,BLOCKING_QUERY_BYTES=16_384;
export const BLOCKING_LIMITS=Object.freeze({performers:64,cameras:32,views:128,assets:129,readSet:1800});
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Pin=z.strictObject({id:StableId,version:Revision});
const Text=(limit:number)=>z.string().min(1).max(limit).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const BlockingPointSchema=z.strictObject({x:z.number().min(0).max(10_000),y:z.number().min(0).max(10_000)});
export const CameraPlacementSchema=z.strictObject({id:StableId,label:Text(128),position:BlockingPointSchema,lookAt:BlockingPointSchema,coverage:z.enum(['directional','wide'])})
  .refine(value=>Math.hypot(value.lookAt.x-value.position.x,value.lookAt.y-value.position.y)>1e-6,{message:'Camera position and look target must differ'});
export type CameraPlacement=z.infer<typeof CameraPlacementSchema>;
export const BlockingLayoutSchema=z.strictObject({floor:z.strictObject({widthM:z.number().positive().max(10_000),depthM:z.number().positive().max(10_000),measurement:z.literal('user_declared')}),
  axis:z.strictObject({from:BlockingPointSchema,to:BlockingPointSchema}).refine(value=>Math.hypot(value.to.x-value.from.x,value.to.y-value.from.y)>1e-6,{message:'Distinct axis coordinates'}),
  performers:z.array(z.strictObject({character:Pin,position:BlockingPointSchema,headingDegrees:z.number().min(0).lt(360)})).max(BLOCKING_LIMITS.performers),cameras:z.array(CameraPlacementSchema).max(BLOCKING_LIMITS.cameras)
}).superRefine((value,ctx)=>{
  const points=[value.axis.from,value.axis.to,...value.performers.map(row=>row.position),...value.cameras.flatMap(row=>[row.position,row.lookAt])];
  if(points.some(point=>point.x>value.floor.widthM||point.y>value.floor.depthM))ctx.addIssue({code:'custom',message:'All declared positions and targets must lie inside the floor'});
  if(new Set(value.performers.map(row=>row.character.id)).size!==value.performers.length||new Set(value.cameras.map(row=>row.id)).size!==value.cameras.length)ctx.addIssue({code:'custom',message:'Unique character placements and camera identities'});
});
export type BlockingLayout=z.infer<typeof BlockingLayoutSchema>;
export const BlockingSourceSchema=z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:Revision,scene:Pin,episode:Pin,director:Pin,sceneRoot:Pin,location:Pin,readSet:z.array(Pin).min(5).max(BLOCKING_LIMITS.readSet)})
  .refine(value=>new Set(value.readSet.map(row=>row.id)).size===value.readSet.length&&[value.scene,value.episode,value.director,value.sceneRoot,value.location].every(pin=>value.readSet.some(row=>row.id===pin.id&&row.version===pin.version)),{message:'Complete distinct blocking source pins'});
export const BlockingBasisSchema=BlockingSourceSchema.safeExtend({contextDigest:DirectorPlanHashSchema});
export const BlockingPlanSchema=z.strictObject({id:StableId,version:Revision,basedOn:BlockingBasisSchema,layout:BlockingLayoutSchema});
export type BlockingPlan=z.infer<typeof BlockingPlanSchema>;
export const BlockingContextQuerySchema=DirectorSceneQuerySchema.extend({director:Pin,sceneRoot:Pin});
export type BlockingContextQuery=z.infer<typeof BlockingContextQuerySchema>;
export class BlockingPlanError extends Error{
  override readonly name='BlockingPlanError';
  constructor(readonly code:'INVALID_INPUT'|'INVALID_GRAPH'|'CONFLICT'|'NOT_FOUND'|'INPUT_LIMIT',readonly context:string){super(`Blocking plan ${code}: ${context}`);}
}
