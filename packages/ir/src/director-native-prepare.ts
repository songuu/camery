import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {DirectorPlanSchema,DirectorPlanStatementSchema,DirectorSceneQuerySchema,DirectorPlanHashSchema,DirectorPlanError} from './director-plan.js';
import {DirectorSceneContextSchema,directorSceneContextMatches,createDirectorPlan,type DirectorSceneContext} from './director-scene-context.js';
import {collectDirectorSceneSource,directorPlanSourceMatches} from './director-plan-source.js';

export const DIRECTOR_NATIVE_COMMAND_BYTES=262_144;
export const DirectorNativeEditSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('create'),id:StableId,statement:DirectorPlanStatementSchema}),
  z.strictObject({kind:z.literal('revise'),id:StableId,expectedVersion:DirectorSceneQuerySchema.shape.scene.shape.version,statement:DirectorPlanStatementSchema})
]);
/** No caller-supplied native package, history or author. The host rebuilds the actual source and checks its complete digest. */
export const DirectorNativePrepareCommandSchema=DirectorSceneQuerySchema.extend({applicationId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),contextDigest:DirectorPlanHashSchema,edit:DirectorNativeEditSchema})
  .refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=DIRECTOR_NATIVE_COMMAND_BYTES,{message:'Complete director native command exceeds its byte budget'});
export type DirectorNativePrepareCommand=z.infer<typeof DirectorNativePrepareCommandSchema>;
const Envelope=z.strictObject({changeId:StableId,operationId:StableId,authorId:StableId});
function fail(code:DirectorPlanError['code'],context:string):never{throw new DirectorPlanError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
/** Pure single-object candidate. The actual version engine separately owns history, identity retirement, locks and adoption. */
export function prepareNativeDirectorPlanChange(input:{head:unknown;context:DirectorSceneContext;command:DirectorNativePrepareCommand;changeId:string;operationId:string;authorId:string}){
  const base=StoryboardPackageV09.safeParse(input.head),context=DirectorSceneContextSchema.safeParse(input.context),command=DirectorNativePrepareCommandSchema.safeParse(input.command),envelope=Envelope.safeParse({changeId:input.changeId,operationId:input.operationId,authorId:input.authorId});if(!base.success||!context.success||!command.success||!envelope.success)fail('INVALID_INPUT','native director preparation inputs');
  const head=base.data,source=context.data,c=command.data,ids=envelope.data;if(head.revision.status!=='adopted'||head.project.id!==c.expectedProjectId||head.package_id!==source.source.packageId||head.revision.number!==c.expectedSnapshotRevision||source.digest!==c.contextDigest||!directorSceneContextMatches(c,source))fail('CONFLICT','exact native director context and baseline');
  const baseReport=validateAnchorNativePackage(head);if(!baseReport.valid)fail(baseReport.errors.some(row=>row.code==='DIRECTOR_INPUT_LIMIT')?'INPUT_LIMIT':'INVALID_GRAPH','native director base graph');
  const proposed=createDirectorPlan({id:c.edit.id,context:source,statement:c.edit.statement});if(!directorPlanSourceMatches(proposed,collectDirectorSceneSource(head,c.scene.id)))fail('CONFLICT','complete actual source membership');
  const occupied=new Set([head.package_id,head.project.id]);for(const rows of Object.values(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);
  if(ids.changeId===ids.operationId||occupied.has(ids.changeId)||occupied.has(ids.operationId)||ids.changeId===c.edit.id||ids.operationId===c.edit.id)fail('CONFLICT','director command identifiers collide with native identities');
  const plans=head.director_plans??[],readSet=[...proposed.basedOn.readSet],preview=structuredClone(head);let operation:z.infer<typeof ChangeSetV09>['ops'][number];
  if(c.edit.kind==='create'){
    if(occupied.has(c.edit.id)||plans.some(row=>row.basedOn.scene.id===c.scene.id))fail('CONFLICT','director identity or scene already has an active plan');preview.director_plans=[...plans,proposed];operation={op:'add',op_id:ids.operationId,collection:'director_plans',value:proposed};
  }else{
    const edit=c.edit,before=plans.find(row=>row.id===edit.id);if(!before)fail('NOT_FOUND','original native director plan');if(before.version!==edit.expectedVersion||before.basedOn.scene.id!==c.scene.id)fail('CONFLICT','original director identity, version and scene');if(before.version>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','director version increment');
    const value=DirectorPlanSchema.parse({...proposed,version:before.version});if(JSON.stringify(value)===JSON.stringify(before))fail('CONFLICT','director content and source are unchanged');readSet.push({id:before.id,version:before.version});preview.director_plans=plans.map(row=>row.id===before.id?{...value,version:before.version+1}:row);operation={op:'replace',op_id:ids.operationId,collection:'director_plans',target:before.id,value};
  }
  if(head.revision.number>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','director snapshot increment');preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};const report=validateAnchorNativePackage(preview);if(!report.valid)fail(report.errors.some(row=>row.code==='DIRECTOR_INPUT_LIMIT')?'INPUT_LIMIT':'INVALID_GRAPH','proposed director graph');
  const request=ChangeSetV09.parse({schema_version:head.schema_version,id:ids.changeId,base_revision:head.revision.number,author:{kind:'user',id:ids.authorId},status:'candidate',base_revisions:readSet,ops:[operation]});const result={request,preview,meaning:'director_native_candidate_only' as const};freeze(result);return result;
}
