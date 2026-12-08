import type {StoryboardPackageV09} from './anchor-native-schema.js';
import {collectDirectorSceneSource,directorPlanSourceMatches} from './director-plan-source.js';
import {DirectorPlanError} from './director-plan.js';
import {sceneAnchorContextIssue} from './anchor-production.js';
import {BLOCKING_LIMITS,BlockingPlanError,type BlockingPlan,type BlockingContextQuery} from './blocking-plan.js';

export type BlockingSource=Pick<StoryboardPackageV09,'scenes'|'episodes'|'beats'|'lines'|'characters'|'locations'|'anchors'|'anchor_views'|'assets'|'director_plans'>;
const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
const ordered=<T extends {id:string}>(rows:T[])=>rows.toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
function fail(code:BlockingPlanError['code'],context:string):never{throw new BlockingPlanError(code,context);}
/** One owned current or historical source view; never a reconstructed formal package. */
export function collectBlockingSource(source:BlockingSource,query:Pick<BlockingContextQuery,'scene'|'director'|'sceneRoot'>){
  let screenplay:ReturnType<typeof collectDirectorSceneSource>;try{screenplay=collectDirectorSceneSource(source,query.scene.id);}catch(problem){if(!(problem instanceof DirectorPlanError))throw problem;fail(problem.code,'screenplay '+problem.context);}
  if(!same(screenplay.scene,query.scene))fail('CONFLICT','exact blocking scene source');
  const director=source.director_plans?.find(row=>row.id===query.director.id);if(!director)fail('NOT_FOUND','owned director source');if(!same(director,query.director)||!directorPlanSourceMatches(director,screenplay))fail('CONFLICT','director pins and complete screenplay membership');
  const sceneRoot=source.anchors.find(row=>row.id===query.sceneRoot.id),location=source.locations.find(row=>row.id===screenplay.scene.location_id);if(!sceneRoot||!location)fail('NOT_FOUND','owned scene root and location');const spec=sceneRoot.production;
  if(!same(sceneRoot,query.sceneRoot)||sceneRoot.kind!=='set'||spec?.kind!=='scene'||sceneAnchorContextIssue(spec,screenplay.scene,location)!==null)fail('CONFLICT','exact root, scene, location and axis spots');
  const views=ordered(source.anchor_views.filter(row=>row.root.id===sceneRoot.id));if(views.length>BLOCKING_LIMITS.views)fail('INPUT_LIMIT','all owned scene views');
  const assetIds=new Set([sceneRoot.asset,...views.map(row=>row.asset)].flatMap(ref=>ref?[ref.assetId]:[])),assets=ordered(source.assets.filter(row=>assetIds.has(row.id)));if(assets.length>BLOCKING_LIMITS.assets)fail('INPUT_LIMIT','all owned scene asset declarations');
  const assetDeclarations=assets.map(row=>({id:row.id,version:row.version,mediaType:row.media_type,status:row.status,sha256:row.file?.sha256??null})),readSet=ordered([...screenplay.readSet,director,sceneRoot,location,...views,...assets].map(({id,version})=>({id,version})));
  if(new Set(readSet.map(row=>row.id)).size!==readSet.length||readSet.length>BLOCKING_LIMITS.readSet)fail('INVALID_GRAPH','unique complete blocking source read set');
  return {screenplay,director,sceneRoot,location,views,assets,assetDeclarations,readSet};
}
export type BlockingSourceFacts=Omit<ReturnType<typeof collectBlockingSource>,'assets'>;
export function blockingSourceMatches(plan:BlockingPlan,source:BlockingSourceFacts):boolean{
  const basis=plan.basedOn,pins=new Map(source.readSet.map(row=>[row.id,row.version])),characters=new Map(source.screenplay.characters.map(row=>[row.id,row.version]));
  return same(basis.scene,source.screenplay.scene)&&same(basis.episode,source.screenplay.episode)&&same(basis.director,source.director)&&same(basis.sceneRoot,source.sceneRoot)&&same(basis.location,source.location)&&basis.readSet.length===pins.size&&basis.readSet.every(row=>pins.get(row.id)===row.version)&&plan.layout.performers.every(row=>characters.get(row.character.id)===row.character.version);
}
