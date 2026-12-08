import {z} from 'zod';
import {StoryboardPackageV09,NativeAnchorSchema,NativeAnchorViewSchema} from './anchor-native-schema.js';
import {DirectorPlanSchema,DirectorPlanHashSchema,DirectorPlanError} from './director-plan.js';
import {prepareDirectorSceneContext,DirectorSceneContextBodySchema,directorPlanCurrentness,directorSceneContextMatches} from './director-scene-context.js';
import {collectDirectorSceneSource,directorPlanSourceMatches} from './director-plan-source.js';
import {sceneAnchorContextIssue} from './anchor-production.js';
import {collectBlockingSource,type BlockingSourceFacts} from './blocking-source.js';
import {BlockingContextQuerySchema,BlockingSourceSchema,BlockingPlanSchema,BlockingLayoutSchema,BlockingPlanError,BLOCKING_CONTEXT_BYTES,BLOCKING_PLAN_BYTES,BLOCKING_LIMITS,type BlockingPlan,type BlockingContextQuery} from './blocking-plan.js';

const Pin=BlockingContextQuerySchema.shape.scene,Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const AssetDeclaration=z.strictObject({id:Pin.shape.id,version:Pin.shape.version,mediaType:z.enum(['image','video','audio']),status:z.enum(['planned','missing','ready']),sha256:DirectorPlanHashSchema.nullable()}).refine(value=>value.status==='ready'?value.sha256!==null:value.sha256===null,{message:'Only ready assets declare a file digest'});
export const BlockingContextBodySchema=z.strictObject({contractVersion:z.literal(1),projectKey:Id,source:BlockingSourceSchema.safeExtend({writeVersion:Pin.shape.version,packageDigest:DirectorPlanHashSchema}),
  screenplay:DirectorSceneContextBodySchema,director:DirectorPlanSchema,sceneRoot:NativeAnchorSchema,location:StoryboardPackageV09.shape.locations.element,views:z.array(NativeAnchorViewSchema).max(BLOCKING_LIMITS.views),assetDeclarations:z.array(AssetDeclaration).max(BLOCKING_LIMITS.assets),meaning:z.literal('blocking_source_only'),mediaProof:z.literal('not_loaded'),nativeState:z.literal('not_changed')});
export const BlockingContextSchema=BlockingContextBodySchema.extend({digest:DirectorPlanHashSchema});
export type BlockingContext=z.infer<typeof BlockingContextSchema>;
const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
function fail(code:BlockingPlanError['code'],context:string):never{throw new BlockingPlanError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
/** Actual current source only. Old roots/director plans require an explicit future retention flow, never a silent rebase. */
export function prepareBlockingContext(input:{projectKey:string;head:unknown;writeVersion:number;packageDigest:string;query:unknown}){
  const parsed=StoryboardPackageV09.safeParse(input.head),query=BlockingContextQuerySchema.safeParse(input.query);if(!parsed.success||!query.success)fail('INVALID_INPUT','native blocking source and query');const head=parsed.data,q=query.data;
  let screenplay:z.infer<typeof DirectorSceneContextBodySchema>;
  try{screenplay=prepareDirectorSceneContext({...input,query:{expectedProjectId:q.expectedProjectId,expectedSnapshotRevision:q.expectedSnapshotRevision,expectedWriteVersion:q.expectedWriteVersion,scene:q.scene}});}catch(problem){if(!(problem instanceof DirectorPlanError))throw problem;fail(problem.code,'screenplay '+problem.context);}
  const director=head.director_plans?.find(row=>row.id===q.director.id);if(!director)fail('NOT_FOUND','adopted scene director plan');if(!same(director,q.director)||!same(director.basedOn.scene,q.scene))fail('CONFLICT','exact director and scene');
  try{if(directorPlanCurrentness(director,head).state!=='current')fail('CONFLICT','director source membership or versions changed');}catch(problem){if(!(problem instanceof DirectorPlanError))throw problem;fail(problem.code,'director source '+problem.context);}
  const {sceneRoot,location,views,assetDeclarations,readSet}=collectBlockingSource(head,q);
  const result=BlockingContextBodySchema.safeParse({contractVersion:1,projectKey:input.projectKey,source:{projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:input.writeVersion,packageDigest:input.packageDigest,scene:q.scene,episode:screenplay.source.episode,director:q.director,sceneRoot:q.sceneRoot,location:{id:location.id,version:location.version},readSet},screenplay,director,sceneRoot,location,views,assetDeclarations,meaning:'blocking_source_only',mediaProof:'not_loaded',nativeState:'not_changed'});if(!result.success)fail('INVALID_GRAPH','complete blocking source declarations');if(new TextEncoder().encode(JSON.stringify(result.data)).byteLength>BLOCKING_CONTEXT_BYTES-2048)fail('INPUT_LIMIT','complete blocking source response');freeze(result.data);return result.data;
}
/** Wire binding only; source ownership, immutable history and response digest are checked by the host/SDK. */
export function blockingContextMatches(query:BlockingContextQuery,value:Omit<BlockingContext,'digest'>):boolean{
  const s=value.source,spec=value.sceneRoot.production,screen=value.screenplay.source;
  if(s.projectId!==query.expectedProjectId||s.snapshotRevision!==query.expectedSnapshotRevision||s.writeVersion!==query.expectedWriteVersion||!same(s.scene,query.scene)||!same(s.director,query.director)||!same(s.sceneRoot,query.sceneRoot)||!same(value.director,s.director)||!same(value.sceneRoot,s.sceneRoot)||!same(value.location,s.location)||spec?.kind!=='scene'||!same(spec.scene,s.scene)||!same(spec.location,s.location)||value.screenplay.scene.location_id!==value.location.id)return false;
  if(value.screenplay.projectKey!==value.projectKey||screen.projectId!==s.projectId||screen.packageId!==s.packageId||screen.packageDigest!==s.packageDigest||screen.snapshotRevision!==s.snapshotRevision||screen.writeVersion!==s.writeVersion||!same(screen.scene,s.scene)||!same(screen.episode,s.episode))return false;
  if(value.sceneRoot.kind!=='set'||sceneAnchorContextIssue(spec,value.screenplay.scene,value.location)!==null||!directorSceneContextMatches(query,value.screenplay)||value.director.basedOn.projectId!==s.projectId||value.director.basedOn.packageId!==s.packageId||value.director.basedOn.snapshotRevision>s.snapshotRevision)return false;
  try{if(!directorPlanSourceMatches(value.director,collectDirectorSceneSource({scenes:[value.screenplay.scene],episodes:[value.screenplay.episode],beats:value.screenplay.beats,lines:value.screenplay.lines,characters:value.screenplay.characters},s.scene.id)))return false;}catch{return false;}
  const expected=[...screen.readSet,value.director,value.sceneRoot,value.location,...value.views,...value.assetDeclarations],pins=new Map(expected.map(row=>[row.id,row.version])),assetIds=new Set([value.sceneRoot.asset,...value.views.map(row=>row.asset)].flatMap(ref=>ref?[ref.assetId]:[]));
  return value.views.every(row=>row.root.id===value.sceneRoot.id)&&value.assetDeclarations.every(row=>assetIds.has(row.id))&&pins.size===expected.length&&s.readSet.length===pins.size&&s.readSet.every(row=>pins.get(row.id)===row.version);
}
/** Pure public facts projection; callers still bind the complete context digest and host-owned source separately. */
export function blockingFactsFromContext(value:Omit<BlockingContext,'digest'>):BlockingSourceFacts{
  const screenplay=value.screenplay;return {screenplay:{scene:screenplay.scene,episode:screenplay.episode,beats:screenplay.beats,lines:screenplay.lines,characters:screenplay.characters,readSet:screenplay.source.readSet},director:value.director,sceneRoot:value.sceneRoot,location:value.location,views:value.views,assetDeclarations:value.assetDeclarations,readSet:value.source.readSet};
}
/** A local layout, not an adopted native object or a claim about measured floor dimensions. */
export function createBlockingPlan(input:{id:string;context:BlockingContext;layout:unknown}):BlockingPlan{
  const parsed=BlockingContextSchema.safeParse(input.context),layout=BlockingLayoutSchema.safeParse(input.layout);if(!parsed.success||!layout.success)fail('INVALID_INPUT','complete blocking context and declared layout');const context=parsed.data,s=context.source,q={expectedProjectId:s.projectId,expectedSnapshotRevision:s.snapshotRevision,expectedWriteVersion:s.writeVersion,scene:s.scene,director:s.director,sceneRoot:s.sceneRoot};if(!blockingContextMatches(q,context))fail('INVALID_INPUT','blocking context membership');
  const allowed=new Map(context.screenplay.characters.map(row=>[row.id,row.version]));if(layout.data.performers.some(row=>allowed.get(row.character.id)!==row.character.version))fail('INVALID_INPUT','performers must use exact scene character versions');const occupied=new Set(s.readSet.map(row=>row.id));if(layout.data.cameras.some(row=>occupied.has(row.id)||row.id===input.id)||occupied.has(input.id))fail('INVALID_INPUT','local plan and camera identities must differ from source identities');
  const {writeVersion:_writeVersion,packageDigest:_packageDigest,...basis}=s,result=BlockingPlanSchema.safeParse({id:input.id,version:1,basedOn:{...basis,contextDigest:context.digest},layout:layout.data});if(!result.success)fail('INVALID_INPUT','blocking plan identity and full layout');if(new TextEncoder().encode(JSON.stringify(result.data)).byteLength>BLOCKING_PLAN_BYTES)fail('INPUT_LIMIT','complete local blocking plan');freeze(result.data);return result.data;
}
