import {StoryboardPackageV09,type StoryboardPackageV09 as NativePackage} from './anchor-native-schema.js';
import {ANCHOR_LIBRARY_BYTES,ANCHOR_GRAPH_LIMITS} from './anchors.js';
import {validateParsedDevelopment} from './legacy/v06-validate.js';
import {validateOutlineGraph} from './outline-validate.js';
import {validateContinuityGraph} from './continuity-validate.js';
import type {Issue,ValidationOptions,ValidationReport} from './legacy/v05-validate.js';
import {anchorProductionKindIssue,sceneAnchorContextIssue,sceneViewRootIssue} from './anchor-production.js';
import {voiceViewRootIssue} from './anchor-voice.js';
import {collectDirectorSceneSource,directorPlanSourceMatches} from './director-plan-source.js';
import {DirectorPlanError,DIRECTOR_PLAN_BYTES} from './director-plan.js';
import {validateBlockingNativeGraph} from './blocking-native-graph.js';
import {validateShotBlockingNativeGraph} from './shot-blocking-native-graph.js';
import {validateShotTakeNativeGraph} from './shot-take-native-graph.js';
import {shotCardReference} from './shot-card-selection.js';
import {rhythmPlanSourceMatches,RHYTHM_PLAN_BYTES} from './rhythm-plan.js';

type Ref={id:string;version:number};
export interface NativeAnchorDependencyIssue{objectId:string;referenceId:string;expectedVersion:number;actualVersion:number|null;where:string}
/** Current snapshot facts only. Historical pin existence still requires native object history at the write boundary. */
export function nativeAnchorDependencyIssues(pkg:NativePackage):NativeAnchorDependencyIssue[]{
  const result:NativeAnchorDependencyIssue[]=[];
  const index=(rows:readonly Ref[])=>new Map(rows.map(row=>[row.id,row.version]));
  const roots=index(pkg.anchors),views=index(pkg.anchor_views),assets=index(pkg.assets),panels=index(pkg.panels),shots=index(pkg.shots),scenes=index(pkg.scenes),locations=index(pkg.locations),characters=index(pkg.characters),materials=new Map([...roots,...views]);
  const inspect=(objectId:string,ref:Ref,rows:ReadonlyMap<string,number>,where:string)=>{
    const actualVersion=rows.get(ref.id)??null;
    if(actualVersion!==ref.version)result.push({objectId,referenceId:ref.id,expectedVersion:ref.version,actualVersion,where});
  };
  for(const [index,root] of pkg.anchors.entries())if(root.asset)inspect(root.id,{id:root.asset.assetId,version:root.asset.assetVersion},assets,`/anchors/${index}/asset`);
  for(const [index,root] of pkg.anchors.entries())if(root.production?.kind==='scene'){
    inspect(root.id,root.production.scene,scenes,`/anchors/${index}/production/scene`);
    inspect(root.id,root.production.location,locations,`/anchors/${index}/production/location`);
  }
  for(const [index,root] of pkg.anchors.entries())if(root.production?.kind==='voice'){
    const spec=root.production;
    if(spec.character)inspect(root.id,spec.character,characters,`/anchors/${index}/production/character`);
    if(spec.source.kind==='cloned'){const ref=spec.source.referenceAudio;inspect(root.id,{id:ref.assetId,version:ref.assetVersion},assets,`/anchors/${index}/production/source/referenceAudio`);}
  }
  for(const [index,view] of pkg.anchor_views.entries()){
    inspect(view.id,view.root,roots,`/anchor_views/${index}/root`);
    if(view.asset)inspect(view.id,{id:view.asset.assetId,version:view.asset.assetVersion},assets,`/anchor_views/${index}/asset`);
  }
  for(const [index,binding] of pkg.anchor_bindings.entries()){
    inspect(binding.id,binding.target,binding.target.kind==='panel'?panels:shots,`/anchor_bindings/${index}/target`);
    for(const [pinIndex,pin] of binding.references.entries())inspect(binding.id,pin,pin.kind==='anchor'?roots:views,`/anchor_bindings/${index}/references/${pinIndex}`);
  }
  for(const [index,shot] of pkg.shots.entries())for(const [pinIndex,pin] of (shot.anchor_refs??[]).entries())inspect(shot.id,pin,materials,`/shots/${index}/anchor_refs/${pinIndex}`);
  return result;
}

export function validateAnchorNativeGraph(pkg:NativePackage):{errors:Issue[];warnings:Issue[]}{
  const errors:Issue[]=[],warnings:Issue[]=[];
  const blocking=validateBlockingNativeGraph(pkg);errors.push(...blocking.errors);warnings.push(...blocking.warnings);
  const shotBlocking=validateShotBlockingNativeGraph(pkg);errors.push(...shotBlocking.errors);warnings.push(...shotBlocking.warnings);
  const shotTakes=validateShotTakeNativeGraph(pkg);errors.push(...shotTakes.errors);warnings.push(...shotTakes.warnings);
  for(const [index,shot] of pkg.shots.entries())for(const selection of shot.method_card_selections??[])if((shot.method_card_refs??[]).filter(ref=>ref===shotCardReference(selection)).length!==1)errors.push({code:'SHOT_CARD_REFERENCE',where:`/shots/${index}/method_card_refs`,message:'Each selected card has one exact versioned legacy-compatible reference'});
  const assets=new Map(pkg.assets.map(row=>[row.id,row])),roots=new Map(pkg.anchors.map(row=>[row.id,row])),scenes=new Map(pkg.scenes.map(row=>[row.id,row])),locations=new Map(pkg.locations.map(row=>[row.id,row]));
  const error=(code:string,where:string,message:string)=>{errors.push({code,where,message});};
  const directorScenes=new Set<string>();
  const rhythmScopes=new Set<string>();
  for(const [index,plan] of (pkg.rhythm_plans??[]).entries()){
    const where=`/rhythm_plans/${index}`,basis=plan.basedOn,key=basis.episode.id+'/'+basis.rendition.id;
    if(rhythmScopes.has(key))error('DUPLICATE_RHYTHM_PLAN',where,'An episode/video pair has one active rhythm plan identity');rhythmScopes.add(key);
    if(basis.projectId!==pkg.project.id||basis.packageId!==pkg.package_id||basis.snapshotRevision>pkg.revision.number)error('RHYTHM_SOURCE_SCOPE',where+'/basedOn','Rhythm source belongs to this package and an existing snapshot');
    if(new TextEncoder().encode(JSON.stringify(plan)).byteLength>RHYTHM_PLAN_BYTES)error('RHYTHM_INPUT_LIMIT',where,'Complete rhythm plan exceeds its byte budget');
    if(!rhythmPlanSourceMatches(plan,pkg)){if(basis.snapshotRevision===pkg.revision.number)error('RHYTHM_SOURCE_MEMBERSHIP',where+'/basedOn','Current rhythm source pins or marker bounds differ');else warnings.push({code:'STALE_RHYTHM_SOURCE',where:where+'/basedOn',message:'Original marked shot sources differ from current scope or versions; no automatic marker migration'});}
  }
  if(new TextEncoder().encode(JSON.stringify(pkg.rhythm_plans??[])).byteLength>8388608)error('RHYTHM_INPUT_LIMIT','/rhythm_plans','Complete rhythm collection exceeds 8 MiB');
  for(const [index,plan] of (pkg.director_plans??[]).entries()){
    const where=`/director_plans/${index}`,basis=plan.basedOn;
    if(directorScenes.has(basis.scene.id))error('DUPLICATE_DIRECTOR_PLAN',where,'A scene has one active director plan identity');directorScenes.add(basis.scene.id);
    if(basis.projectId!==pkg.project.id||basis.packageId!==pkg.package_id||basis.snapshotRevision>pkg.revision.number)error('DIRECTOR_SOURCE_SCOPE',where+'/basedOn','Director source must belong to this package and an existing snapshot');
    if(new TextEncoder().encode(JSON.stringify(plan)).byteLength>DIRECTOR_PLAN_BYTES)error('DIRECTOR_INPUT_LIMIT',where,'Complete director plan exceeds its byte budget');
    try{if(!directorPlanSourceMatches(plan,collectDirectorSceneSource(pkg,basis.scene.id))){if(basis.snapshotRevision===pkg.revision.number)error('DIRECTOR_SOURCE_MEMBERSHIP',where+'/basedOn','Current-snapshot source pins must include the exact complete scene membership');else warnings.push({code:'STALE_DIRECTOR_SOURCE',where:where+'/basedOn',message:'Pinned scene source differs from current complete membership or versions'});}}
    catch(problem){if(!(problem instanceof DirectorPlanError))throw problem;if(basis.snapshotRevision===pkg.revision.number)error(problem.code==='INPUT_LIMIT'?'DIRECTOR_INPUT_LIMIT':'DIRECTOR_SOURCE_MEMBERSHIP',where+'/basedOn',problem.message);else warnings.push({code:'STALE_DIRECTOR_SOURCE',where:where+'/basedOn',message:problem.message});}
  }
  if(new TextEncoder().encode(JSON.stringify(pkg.director_plans??[])).byteLength>8_388_608)error('DIRECTOR_INPUT_LIMIT','/director_plans','Complete native director collection exceeds 8 MiB');
  const unique=(refs:readonly Ref[],where:string)=>{if(new Set(refs.map(ref=>`${ref.id}:${ref.version}`)).size!==refs.length)error('DUPLICATE_ANCHOR_REFERENCE',where,'An exact material version may occur only once');};
  const asset=(ref:NativePackage['anchors'][number]['asset'],expected:'image'|'audio'|null,where:string)=>{
    if(!ref)return;
    if(expected!==null&&ref.mediaType!==expected)error('ANCHOR_MEDIA_TYPE',where,'Anchor material type differs from the root category');
    const stored=assets.get(ref.assetId);
    // An old asset pin is not compared with the bytes or media type of a newer revision.
    if(!stored||stored.version!==ref.assetVersion)return;
    if(stored.media_type!==ref.mediaType||stored.status!=='ready'||stored.file.sha256!==ref.sha256)error('ANCHOR_ASSET_BINDING',where,'Media must match an existing declared ready native asset revision and SHA-256');
  };
  let edges=0;
  for(const [index,root] of pkg.anchors.entries()){
    asset(root.asset,root.kind==='voice'?'audio':'image',`/anchors/${index}/asset`);if(root.asset)edges++;
    const kindIssue=anchorProductionKindIssue(root);if(kindIssue)error('ANCHOR_PRODUCTION_KIND',`/anchors/${index}/production`,kindIssue);
    if(root.production?.kind==='scene'){
      const spec=root.production,scene=scenes.get(spec.scene.id),location=locations.get(spec.location.id);edges+=2;
      // A newer scene/location cannot certify or invalidate the content of an old pinned version.
      if(scene?.version===spec.scene.version&&location?.version===spec.location.version){const issue=sceneAnchorContextIssue(spec,scene,location);if(issue)error('ANCHOR_SCENE_CONTEXT',`/anchors/${index}/production`,issue);}
    }
    if(root.production?.kind==='voice'){
      const spec=root.production;if(spec.character)edges++;
      if(spec.source.kind==='cloned'){asset(spec.source.referenceAudio,'audio',`/anchors/${index}/production/source/referenceAudio`);edges++;}
    }
  }
  for(const [index,view] of pkg.anchor_views.entries()){
    const root=roots.get(view.root.id);
    if(root?.version===view.root.version){
      const issue=sceneViewRootIssue(view,root);if(issue)error('ANCHOR_SCENE_VIEW',`/anchor_views/${index}/sceneOrientation`,issue);
      const voiceIssue=voiceViewRootIssue(view,root);if(voiceIssue)error('ANCHOR_VOICE_VIEW',`/anchor_views/${index}/voiceEmotion`,voiceIssue);
    }
    asset(view.asset,root?.version===view.root.version?(root.kind==='voice'?'audio':'image'):null,`/anchor_views/${index}/asset`);edges+=view.asset?2:1;
  }
  const targets=new Set<string>();
  for(const [index,binding] of pkg.anchor_bindings.entries()){
    const target=`${binding.target.kind}:${binding.target.id}`;
    if(targets.has(target))error('DUPLICATE_ANCHOR_BINDING',`/anchor_bindings/${index}/target`,'Each native target has a single versioned material binding');targets.add(target);
    unique(binding.references,`/anchor_bindings/${index}/references`);edges+=binding.references.length+1;
  }
  for(const [index,shot] of pkg.shots.entries()){unique(shot.anchor_refs??[],`/shots/${index}/anchor_refs`);edges+=(shot.anchor_refs??[]).length;}
  if(edges>ANCHOR_GRAPH_LIMITS.edges||pkg.anchors.length+pkg.anchor_views.length+pkg.anchor_bindings.length>ANCHOR_GRAPH_LIMITS.nodes)error('ANCHOR_INPUT_LIMIT','/anchors','Native anchor graph exceeds its node or edge limit');
  if(new TextEncoder().encode(JSON.stringify({anchors:pkg.anchors,anchor_views:pkg.anchor_views,anchor_bindings:pkg.anchor_bindings})).byteLength>ANCHOR_LIBRARY_BYTES)error('ANCHOR_INPUT_LIMIT','/anchors','Native anchor collections exceed 8 MiB');
  for(const issue of nativeAnchorDependencyIssues(pkg)){
    const message=`Pinned ${issue.referenceId} v${issue.expectedVersion}; current ${issue.actualVersion??'missing'}`;
    if(issue.actualVersion===null)error('MISSING_ANCHOR_REFERENCE',issue.where,message);
    else if(issue.expectedVersion>issue.actualVersion)error('FUTURE_ANCHOR_REFERENCE',issue.where,message);
    else warnings.push({code:'STALE_ANCHOR_REFERENCE',where:issue.where,message});
  }
  return {errors,warnings};
}

/** Opt-in v09 boundary; existing v05–v08 runtime paths are deliberately unchanged until host integration. */
export function validateAnchorNativePackage(input:unknown,options:ValidationOptions={}):ValidationReport{
  const parsed=StoryboardPackageV09.safeParse(input);
  if(!parsed.success)return {valid:false,errors:parsed.error.issues.map(issue=>({code:'SCHEMA',where:'/'+issue.path.join('/'),message:issue.message})),warnings:[],meaning:'仅检查结构、引用、版本和声明；不代表真实模型质量或人工批准。'};
  const pkg=parsed.data,core=validateParsedDevelopment(pkg,options,true),outline=validateOutlineGraph(pkg),continuity=validateContinuityGraph(pkg),anchors=validateAnchorNativeGraph(pkg);
  const errors=[...core.errors,...outline.errors,...continuity.errors,...anchors.errors];
  return {...core,valid:errors.length===0,errors,warnings:[...core.warnings,...outline.warnings,...continuity.warnings,...anchors.warnings]};
}

