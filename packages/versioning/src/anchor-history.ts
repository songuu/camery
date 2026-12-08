import {Asset,StoryboardPackageV09,NativeAnchorSchema,NativeAnchorViewSchema,NativeAnchorBindingSchema,ANCHOR_NATIVE_SCHEMA_VERSION} from '@camery/ir';
import type {AnchorAsset,AnchorPin,MaterialPin} from '@camery/ir/anchors';
import {VersioningError} from './errors';
import {jsonSignature,objects} from './objects';
import type {VersionState} from './types';
import {anchorProductionKindIssue,sceneAnchorContextIssue,sceneViewRootIssue} from '@camery/ir/anchor-production';
import {voiceViewRootIssue} from '@camery/ir/anchor-voice';
import {assertDirectorHistory} from './director-history.js';
import {assertBlockingHistory} from './blocking-history.js';
import {assertShotBlockingHistory} from './shot-blocking-history.js';
import {assertShotTakeHistory} from './shot-take-history.js';
import {assertShotCardHistory} from './shot-card-history.js';
import {assertRhythmHistory} from './rhythm-history.js';

const historicalCollections=new Set(['assets','anchors','anchor_views','anchor_bindings','panels','shots','scenes','locations','characters']);
const key=(collection:string,id:string,version:number)=>JSON.stringify([collection,id,version]);
function fail(where:string,message:string):never{throw new VersioningError('ANCHOR_HISTORY',where,message);}

/** Exact old material facts come from owned native history, never from a local file or a newer head's metadata. */
export function assertAnchorHistory(state:VersionState,proposed:VersionState['head'],transientTakes:readonly Record<string,unknown>[]=[]):void{
  if(proposed.schema_version!==ANCHOR_NATIVE_SCHEMA_VERSION)return;
  assertDirectorHistory(state,proposed);
  assertBlockingHistory(state,proposed);
  assertShotBlockingHistory(state,proposed);
  assertShotTakeHistory(state,proposed,transientTakes);
  assertShotCardHistory(state,proposed);
  assertRhythmHistory(state,proposed);
  const values=new Map<string,Record<string,unknown>>();
  const add=(collection:string,id:string,version:number,value:Record<string,unknown>)=>{
    const identity=key(collection,id,version),previous=values.get(identity);
    if(previous&&jsonSignature(previous)!==jsonSignature(value))fail('/objects/'+id,'Native history contains contradictory values for one exact version');
    values.set(identity,value);
  };
  for(const row of state.revisions)if(row.value&&historicalCollections.has(row.collection))add(row.collection,row.object_id,row.version,row.value);
  for(const pkg of [state.head,proposed])for(const [id,row] of objects(pkg))if(historicalCollections.has(row.collection))add(row.collection,id,row.value.version,row.value);
  const read=(collection:string,id:string,version:number,where:string)=>{
    const value=values.get(key(collection,id,version));
    if(!value||value['id']!==id||value['version']!==version)fail(where,'The exact pinned native version is absent from immutable object history');
    return value;
  };
  const asset=(ref:AnchorAsset|null,media:'image'|'audio',where:string)=>{
    if(!ref)return;
    const parsed=Asset.safeParse(read('assets',ref.assetId,ref.assetVersion,where));
    if(!parsed.success||parsed.data.status!=='ready'||parsed.data.media_type!==media||ref.mediaType!==media||parsed.data.file.sha256!==ref.sha256)fail(where,'Pinned historical media declaration, type or SHA-256 does not match');
  };
  const checkedRoots=new Map<string,ReturnType<typeof NativeAnchorSchema.parse>>(),checkedViews=new Set<string>();
  const root=(ref:Pick<AnchorPin,'id'|'version'>,where:string)=>{
    const identity=key('anchors',ref.id,ref.version),cached=checkedRoots.get(identity);if(cached)return cached;
    const parsed=NativeAnchorSchema.safeParse(read('anchors',ref.id,ref.version,where));if(!parsed.success)fail(where,'Pinned historical root has an invalid native shape');
    const kindIssue=anchorProductionKindIssue(parsed.data);if(kindIssue)fail(where+'/production',kindIssue);
    const spec=parsed.data.production;
    if(spec?.kind==='scene'){
      const scene=StoryboardPackageV09.shape.scenes.element.safeParse(read('scenes',spec.scene.id,spec.scene.version,where+'/production/scene'));
      const location=StoryboardPackageV09.shape.locations.element.safeParse(read('locations',spec.location.id,spec.location.version,where+'/production/location'));
      if(!scene.success||!location.success)fail(where+'/production','Exact scene anchor declarations have an invalid native shape');
      const issue=sceneAnchorContextIssue(spec,scene.data,location.data);if(issue)fail(where+'/production',issue);
    }
    if(spec?.kind==='voice'){
      if(spec.character&&!StoryboardPackageV09.shape.characters.element.safeParse(read('characters',spec.character.id,spec.character.version,where+'/production/character')).success)fail(where+'/production/character','Exact voice character declaration has an invalid native shape');
      if(spec.source.kind==='cloned')asset(spec.source.referenceAudio,'audio',where+'/production/source/referenceAudio');
    }
    asset(parsed.data.asset,parsed.data.kind==='voice'?'audio':'image',where+'/asset');checkedRoots.set(identity,parsed.data);return parsed.data;
  };
  const view=(ref:{id:string;version:number},where:string)=>{
    const identity=key('anchor_views',ref.id,ref.version);if(checkedViews.has(identity))return;
    const parsed=NativeAnchorViewSchema.safeParse(read('anchor_views',ref.id,ref.version,where));if(!parsed.success)fail(where,'Pinned historical view has an invalid native shape');
    const original=root(parsed.data.root,where+'/root');const issue=sceneViewRootIssue(parsed.data,original);if(issue)fail(where+'/sceneOrientation',issue);const voiceIssue=voiceViewRootIssue(parsed.data,original);if(voiceIssue)fail(where+'/voiceEmotion',voiceIssue);asset(parsed.data.asset,original.kind==='voice'?'audio':'image',where+'/asset');checkedViews.add(identity);
  };
  const material=(ref:Exclude<MaterialPin,{kind:'keyframe'}>,where:string)=>{if(ref.kind==='anchor')root(ref,where);else view(ref,where);};
  const previous=state.head.schema_version===ANCHOR_NATIVE_SCHEMA_VERSION?state.head:null;
  const previousRoots=new Map(previous?.anchors.map(row=>[row.id,row])??[]),previousViews=new Map(previous?.anchor_views.map(row=>[row.id,row])??[]),previousBindings=new Map(previous?.anchor_bindings.map(row=>[row.id,row])??[]);
  for(const [index,row] of proposed.anchors.entries()){
    if(previousRoots.has(row.id)&&previousRoots.get(row.id)!.kind!==row.kind)fail(`/anchors/${index}/kind`,'A root identity cannot change its category');
    root(row,`/anchors/${index}`);
  }
  for(const [index,row] of proposed.anchor_views.entries()){
    if(previousViews.has(row.id)&&previousViews.get(row.id)!.root.id!==row.root.id)fail(`/anchor_views/${index}/root`,'A derived identity cannot move to a different root');
    view(row,`/anchor_views/${index}`);
  }
  for(const [index,row] of proposed.anchor_bindings.entries()){
    const before=previousBindings.get(row.id);
    if(before&&(before.target.id!==row.target.id||before.target.kind!==row.target.kind))fail(`/anchor_bindings/${index}/target`,'A material binding cannot move to a different target identity');
    const schema=row.target.kind==='panel'?StoryboardPackageV09.shape.panels.element:StoryboardPackageV09.shape.shots.element;
    if(!schema.safeParse(read(row.target.kind==='panel'?'panels':'shots',row.target.id,row.target.version,`/anchor_bindings/${index}/target`)).success)fail(`/anchor_bindings/${index}/target`,'Pinned target has an invalid native shape');
    if(!NativeAnchorBindingSchema.safeParse(row).success)fail(`/anchor_bindings/${index}`,'Invalid native material binding');
    for(const [pinIndex,pin] of row.references.entries())material(pin,`/anchor_bindings/${index}/references/${pinIndex}`);
  }
  const rootIds=new Set(proposed.anchors.map(row=>row.id));
  for(const [index,shot] of proposed.shots.entries())for(const [pinIndex,pin] of (shot.anchor_refs??[]).entries())material({...pin,kind:rootIds.has(pin.id)?'anchor':'derived_view'},`/shots/${index}/anchor_refs/${pinIndex}`);
}
