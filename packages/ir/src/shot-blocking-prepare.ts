import {z} from 'zod';
import {StoryboardPackageV09,ChangeSetV09,NativeShotSchema} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {BlockingPlanError} from './blocking-plan.js';
import {DirectorPlanHashSchema} from './director-plan.js';
import {ShotBlockingSchema,ShotBlockingChoiceSchema} from './shot-blocking.js';
import {ShotBlockingQuerySchema,ShotBlockingContextSchema,shotBlockingContextMatches,SHOT_BLOCKING_SHOT_BYTES,type ShotBlockingContext} from './shot-blocking-context.js';
import {collectBlockingSource} from './blocking-source.js';
import {chooseShotBlockingReference,assertShotBlockingSource} from './shot-blocking-source.js';

export const SHOT_BLOCKING_COMMAND_BYTES=32_768;
export const ShotBlockingPrepareCommandSchema=ShotBlockingQuerySchema.extend({applicationId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),contextDigest:DirectorPlanHashSchema,choice:ShotBlockingChoiceSchema})
  .refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=SHOT_BLOCKING_COMMAND_BYTES,{message:'Complete shot camera command exceeds its byte budget'});
export type ShotBlockingPrepareCommand=z.infer<typeof ShotBlockingPrepareCommandSchema>;
const Id=ShotBlockingQuerySchema.shape.cameraId,Envelope=z.strictObject({changeId:Id,operationId:Id,authorId:Id});
function fail(code:BlockingPlanError['code'],context:string):never{throw new BlockingPlanError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
/** One indivisible shot update fixes layout/camera/reference and preserves all manually authored shot fields. */
export function prepareNativeShotBlockingChange(input:{head:unknown;context:ShotBlockingContext;command:ShotBlockingPrepareCommand;changeId:string;operationId:string;authorId:string}){
  const parsed=StoryboardPackageV09.safeParse(input.head),context=ShotBlockingContextSchema.safeParse(input.context),command=ShotBlockingPrepareCommandSchema.safeParse(input.command),envelope=Envelope.safeParse({changeId:input.changeId,operationId:input.operationId,authorId:input.authorId});if(!parsed.success||!context.success||!command.success||!envelope.success)fail('INVALID_INPUT','native shot camera preparation inputs');const head=parsed.data,c=command.data,ids=envelope.data,value=context.data;
  if(head.revision.status!=='adopted'||head.project.id!==c.expectedProjectId||head.package_id!==value.source.packageId||head.revision.number!==c.expectedSnapshotRevision||value.digest!==c.contextDigest||!shotBlockingContextMatches(c,value))fail('CONFLICT','exact shot camera context and native baseline');if(!validateAnchorNativePackage(head).valid)fail('INVALID_GRAPH','native shot camera base');
  const shot=head.shots.find(row=>row.id===c.shot.id),plan=head.blocking_plans?.find(row=>row.id===c.plan.id);if(!shot||!plan)fail('NOT_FOUND','actual adopted shot and layout');if(JSON.stringify(shot)!==JSON.stringify(value.shot)||JSON.stringify(plan)!==JSON.stringify(value.plan))fail('CONFLICT','whole actual shot and adopted layout');
  const source=collectBlockingSource(head,plan.basedOn),reference=chooseShotBlockingReference(plan,source,c.cameraId,c.choice),binding=ShotBlockingSchema.parse({plan:c.plan,reference}),set={camera_placement_id:c.cameraId,blocking:binding};
  if(shot.camera_placement_id===set.camera_placement_id&&shot.blocking&&JSON.stringify(shot.blocking)===JSON.stringify(binding))fail('CONFLICT','shot camera and reference are unchanged');
  const occupied=new Set([head.package_id,head.project.id]);for(const values of Object.values(head))if(Array.isArray(values))for(const row of values)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);for(const layout of head.blocking_plans??[])for(const camera of layout.layout.cameras)occupied.add(camera.id);
  if(ids.changeId===ids.operationId||occupied.has(ids.changeId)||occupied.has(ids.operationId))fail('CONFLICT','shot camera operation identities collide with native objects');
  if(shot.version>=Number.MAX_SAFE_INTEGER||head.revision.number>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','shot or snapshot version increment');const next=NativeShotSchema.parse({...shot,...set,version:shot.version+1});assertShotBlockingSource(next,plan,source);
  if(new TextEncoder().encode(JSON.stringify(next)).byteLength>SHOT_BLOCKING_SHOT_BYTES)fail('INPUT_LIMIT','complete proposed shot camera record');
  const preview=structuredClone(head);preview.shots=preview.shots.map(row=>row.id===shot.id?next:row);preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};if(!validateAnchorNativePackage(preview).valid)fail('INVALID_GRAPH','proposed shot camera binding');
  const actualReadSet=[...source.readSet,{id:plan.id,version:plan.version},{id:shot.id,version:shot.version}].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);if(JSON.stringify(actualReadSet)!==JSON.stringify(value.source.readSet))fail('CONFLICT','complete actual shot camera read set');
  const request=ChangeSetV09.parse({schema_version:head.schema_version,id:ids.changeId,base_revision:head.revision.number,author:{kind:'user',id:ids.authorId},status:'candidate',base_revisions:actualReadSet,ops:[{op:'update',op_id:ids.operationId,collection:'shots',target:shot.id,set}]}),result={request,preview,meaning:'shot_camera_candidate_only' as const};freeze(result);return result;
}
