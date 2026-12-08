import {z} from 'zod';
import {StoryboardPackageV09,NativeShotSchema,NativeAnchorViewSchema} from './anchor-native-schema.js';
import {BlockingPlanSchema,CameraPlacementSchema,BlockingPlanError} from './blocking-plan.js';
import {DirectorPlanHashSchema} from './director-plan.js';
import {BlockingContextBodySchema,prepareBlockingContext,blockingContextMatches,blockingFactsFromContext} from './blocking-context.js';
import {collectBlockingSource,blockingSourceMatches} from './blocking-source.js';
import {eligibleShotSceneViews} from './shot-blocking-source.js';

export const SHOT_BLOCKING_QUERY_BYTES=16_384,SHOT_BLOCKING_CONTEXT_BYTES=4_194_304;
export const SHOT_BLOCKING_SHOT_BYTES=262_144;
const Pin=BlockingPlanSchema.shape.basedOn.shape.scene,Revision=Pin.shape.version,Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export const ShotBlockingQuerySchema=z.strictObject({expectedProjectId:Pin.shape.id,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,shot:Pin,plan:Pin,cameraId:Pin.shape.id});
export type ShotBlockingQuery=z.infer<typeof ShotBlockingQuerySchema>;
export const ShotBlockingContextBodySchema=z.strictObject({contractVersion:z.literal(1),projectKey:Id,source:z.strictObject({projectId:Pin.shape.id,packageId:Pin.shape.id,snapshotRevision:Revision,writeVersion:Revision,packageDigest:DirectorPlanHashSchema,readSet:z.array(Pin).min(7).max(1802)}).refine(value=>new Set(value.readSet.map(row=>row.id)).size===value.readSet.length,{message:'Unique complete shot camera source pins'}),shot:NativeShotSchema.refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=SHOT_BLOCKING_SHOT_BYTES,{message:'Complete shot exceeds camera preparation budget'}),plan:BlockingPlanSchema,camera:CameraPlacementSchema,blockingSource:BlockingContextBodySchema,orientation:z.enum(['forward','reverse','wide']).nullable(),candidates:z.array(NativeAnchorViewSchema).max(128),meaning:z.literal('shot_camera_source_only'),mediaProof:z.literal('not_loaded'),nativeState:z.literal('not_changed')});
export const ShotBlockingContextSchema=ShotBlockingContextBodySchema.extend({digest:DirectorPlanHashSchema});
export type ShotBlockingContext=z.infer<typeof ShotBlockingContextSchema>;
const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
function fail(code:BlockingPlanError['code'],context:string):never{throw new BlockingPlanError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
export function prepareShotBlockingContext(input:{projectKey:string;head:unknown;writeVersion:number;packageDigest:string;query:unknown}){
  const parsed=StoryboardPackageV09.safeParse(input.head),query=ShotBlockingQuerySchema.safeParse(input.query);if(!parsed.success||!query.success)fail('INVALID_INPUT','native shot camera source and query');const head=parsed.data,q=query.data;
  if(head.revision.status!=='adopted'||head.project.id!==q.expectedProjectId||head.revision.number!==q.expectedSnapshotRevision||input.writeVersion!==q.expectedWriteVersion)fail('CONFLICT','shot camera adopted dual versions');
  const shot=head.shots.find(row=>row.id===q.shot.id),plan=head.blocking_plans?.find(row=>row.id===q.plan.id);if(!shot||!plan)fail('NOT_FOUND','actual adopted shot and layout');if(!same(shot,q.shot)||!same(plan,q.plan)||shot.scene_id!==plan.basedOn.scene.id)fail('CONFLICT','exact shot, layout and shared scene');
  if(new TextEncoder().encode(JSON.stringify(shot)).byteLength>SHOT_BLOCKING_SHOT_BYTES)fail('INPUT_LIMIT','complete shot camera preparation record');
  const source=collectBlockingSource(head,plan.basedOn);if(!blockingSourceMatches(plan,source))fail('CONFLICT','layout source changed before shot camera preparation');const result=eligibleShotSceneViews(plan,source,q.cameraId);
  const b=plan.basedOn,blockingSource=prepareBlockingContext({...input,query:{expectedProjectId:q.expectedProjectId,expectedSnapshotRevision:q.expectedSnapshotRevision,expectedWriteVersion:q.expectedWriteVersion,scene:b.scene,director:b.director,sceneRoot:b.sceneRoot}}),readSet=[...source.readSet,{id:plan.id,version:plan.version},{id:shot.id,version:shot.version}].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const body=ShotBlockingContextBodySchema.safeParse({contractVersion:1,projectKey:input.projectKey,source:{projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:input.writeVersion,packageDigest:input.packageDigest,readSet},shot,plan,camera:result.camera,blockingSource,orientation:result.orientation,candidates:result.candidates,meaning:'shot_camera_source_only',mediaProof:'not_loaded',nativeState:'not_changed'});if(!body.success)fail('INVALID_GRAPH','complete shot camera source response');if(new TextEncoder().encode(JSON.stringify(body.data)).byteLength>SHOT_BLOCKING_CONTEXT_BYTES-2048)fail('INPUT_LIMIT','complete shot camera context');freeze(body.data);return body.data;
}
export function shotBlockingContextMatches(query:ShotBlockingQuery,value:ShotBlockingContext):boolean{
  const s=value.source,b=value.plan.basedOn,c=value.blockingSource.source;
  if(s.projectId!==query.expectedProjectId||s.snapshotRevision!==query.expectedSnapshotRevision||s.writeVersion!==query.expectedWriteVersion||!same(value.shot,query.shot)||!same(value.plan,query.plan)||value.camera.id!==query.cameraId||value.shot.scene_id!==b.scene.id||b.projectId!==s.projectId||b.packageId!==s.packageId||b.snapshotRevision>s.snapshotRevision)return false;
  if(value.blockingSource.projectKey!==value.projectKey||c.projectId!==s.projectId||c.packageId!==s.packageId||c.snapshotRevision!==s.snapshotRevision||c.writeVersion!==s.writeVersion||c.packageDigest!==s.packageDigest||!blockingContextMatches({expectedProjectId:s.projectId,expectedSnapshotRevision:s.snapshotRevision,expectedWriteVersion:s.writeVersion,scene:b.scene,director:b.director,sceneRoot:b.sceneRoot},value.blockingSource))return false;
  const facts=blockingFactsFromContext(value.blockingSource);try{const result=eligibleShotSceneViews(value.plan,facts,query.cameraId);if(result.orientation!==value.orientation||JSON.stringify(result.camera)!==JSON.stringify(value.camera)||JSON.stringify(result.candidates)!==JSON.stringify(value.candidates))return false;}catch{return false;}
  const expected=[...c.readSet,{id:value.plan.id,version:value.plan.version},{id:value.shot.id,version:value.shot.version}],pins=new Map(expected.map(row=>[row.id,row.version]));return pins.size===expected.length&&s.readSet.length===pins.size&&s.readSet.every(row=>pins.get(row.id)===row.version);
}
