import {z} from 'zod';
import {StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {BlockingContextQuerySchema,BlockingLayoutSchema,BlockingPlanSchema,BlockingPlanError} from './blocking-plan.js';
import {DirectorPlanHashSchema} from './director-plan.js';
import {BlockingContextSchema,blockingContextMatches,createBlockingPlan,type BlockingContext} from './blocking-context.js';
import {collectBlockingSource,blockingSourceMatches} from './blocking-source.js';

export const BLOCKING_NATIVE_COMMAND_BYTES=262_144;
const Pin=BlockingContextQuerySchema.shape.scene;
export const BlockingNativeEditSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('create'),id:Pin.shape.id,layout:BlockingLayoutSchema}),
  z.strictObject({kind:z.literal('revise'),id:Pin.shape.id,expectedVersion:Pin.shape.version,layout:BlockingLayoutSchema})
]);
export const BlockingNativePrepareCommandSchema=BlockingContextQuerySchema.extend({applicationId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),contextDigest:DirectorPlanHashSchema,edit:BlockingNativeEditSchema})
  .refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=BLOCKING_NATIVE_COMMAND_BYTES,{message:'Complete blocking command exceeds its byte budget'});
export type BlockingNativePrepareCommand=z.infer<typeof BlockingNativePrepareCommandSchema>;
const Envelope=z.strictObject({changeId:Pin.shape.id,operationId:Pin.shape.id,authorId:Pin.shape.id});
function fail(code:BlockingPlanError['code'],context:string):never{throw new BlockingPlanError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
/** One complete layout edit. Owned history, locks, retired camera IDs and human adoption remain version-engine decisions. */
export function prepareNativeBlockingPlanChange(input:{head:unknown;context:BlockingContext;command:BlockingNativePrepareCommand;changeId:string;operationId:string;authorId:string}){
  const base=StoryboardPackageV09.safeParse(input.head),context=BlockingContextSchema.safeParse(input.context),command=BlockingNativePrepareCommandSchema.safeParse(input.command),envelope=Envelope.safeParse({changeId:input.changeId,operationId:input.operationId,authorId:input.authorId});if(!base.success||!context.success||!command.success||!envelope.success)fail('INVALID_INPUT','native blocking preparation inputs');
  const head=base.data,c=command.data,source=context.data,ids=envelope.data;if(head.revision.status!=='adopted'||head.project.id!==c.expectedProjectId||head.package_id!==source.source.packageId||head.revision.number!==c.expectedSnapshotRevision||source.digest!==c.contextDigest||!blockingContextMatches(c,source))fail('CONFLICT','exact native blocking context and baseline');
  const baseReport=validateAnchorNativePackage(head);if(!baseReport.valid)fail(baseReport.errors.some(row=>row.code==='BLOCKING_INPUT_LIMIT')?'INPUT_LIMIT':'INVALID_GRAPH','native blocking base');
  const proposed=createBlockingPlan({id:c.edit.id,context:source,layout:c.edit.layout});if(!blockingSourceMatches(proposed,collectBlockingSource(head,c)))fail('CONFLICT','complete actual blocking source membership');
  const occupied=new Set([head.package_id,head.project.id]);for(const values of Object.values(head))if(Array.isArray(values))for(const row of values)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);for(const plan of head.blocking_plans??[])for(const camera of plan.layout.cameras)occupied.add(camera.id);
  if(ids.changeId===ids.operationId||ids.changeId===c.edit.id||ids.operationId===c.edit.id||occupied.has(ids.changeId)||occupied.has(ids.operationId))fail('CONFLICT','blocking command identifiers collide with native identities');
  const plans=head.blocking_plans??[],edit=c.edit,before=edit.kind==='revise'?plans.find(row=>row.id===edit.id):undefined,oldCameras=new Set(before?.layout.cameras.map(row=>row.id)??[]);
  for(const camera of proposed.layout.cameras)if(camera.id===ids.changeId||camera.id===ids.operationId||occupied.has(camera.id)&&!oldCameras.has(camera.id))fail('CONFLICT','camera identity collides with another native owner');
  const preview=structuredClone(head),readSet=[...proposed.basedOn.readSet];let operation:z.infer<typeof ChangeSetV09>['ops'][number];
  if(edit.kind==='create'){
    if(occupied.has(edit.id)||plans.some(row=>row.basedOn.scene.id===c.scene.id))fail('CONFLICT','blocking identity or scene already has an active plan');preview.blocking_plans=[...plans,proposed];operation={op:'add',op_id:ids.operationId,collection:'blocking_plans',value:proposed};
  }else{
    if(!before)fail('NOT_FOUND','original native blocking plan');if(before.version!==edit.expectedVersion||before.basedOn.scene.id!==c.scene.id)fail('CONFLICT','original blocking identity, version and scene');if(before.version>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','blocking version increment');
    const value=BlockingPlanSchema.parse({...proposed,version:before.version});if(JSON.stringify(before)===JSON.stringify(value))fail('CONFLICT','blocking source and layout are unchanged');readSet.push({id:before.id,version:before.version});preview.blocking_plans=plans.map(row=>row.id===before.id?{...value,version:before.version+1}:row);operation={op:'replace',op_id:ids.operationId,collection:'blocking_plans',target:before.id,value};
  }
  if(head.revision.number>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','blocking snapshot increment');preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};const report=validateAnchorNativePackage(preview);if(!report.valid)fail(report.errors.some(row=>row.code==='BLOCKING_INPUT_LIMIT')?'INPUT_LIMIT':'INVALID_GRAPH','proposed blocking graph');
  const request=ChangeSetV09.parse({schema_version:head.schema_version,id:ids.changeId,base_revision:head.revision.number,author:{kind:'user',id:ids.authorId},status:'candidate',base_revisions:readSet,ops:[operation]}),result={request,preview,meaning:'blocking_native_candidate_only' as const};freeze(result);return result;
}
