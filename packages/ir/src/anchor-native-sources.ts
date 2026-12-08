import {z} from 'zod';
import {Asset} from './legacy/v05-schema.js';
import {NativeAnchorSchema,NativeAnchorViewSchema,StoryboardPackageV09,type StoryboardPackageV09 as NativePackage} from './anchor-native-schema.js';
import {AnchorRetainedSourcesSchema,anchorSourceKey,type AnchorSourcePin,type AnchorSourceHistoryRecord,type AnchorRetainedSource} from './anchor-native-retention.js';
import type {AnchorAsset} from './anchors.js';
import {anchorProductionKindIssue,sceneAnchorContextIssue,sceneViewRootIssue,type AnchorProduction,type SceneAnchorSpec} from './anchor-production.js';
import {voiceViewRootIssue} from './anchor-voice.js';

type Failure=(code:'INVALID_INPUT'|'INVALID_GRAPH'|'NOT_FOUND'|'STALE_SOURCE'|'INPUT_LIMIT',context:string)=>never;
type Collection=AnchorSourcePin['collection'];
const key=anchorSourceKey;
/** Choosing a frozen source includes its fixed dependency tree; writes still require the current object version. */
export function createAnchorNativeSources(input:{head:NativePackage;history:readonly AnchorSourceHistoryRecord[];retainedSources:readonly AnchorRetainedSource[];onCurrent:(ref:{id:string;version:number})=>void;fail:Failure}){
  const {head}=input;
  function fail(code:Parameters<Failure>[0],context:string):never{return input.fail(code,context);}
  const parsed=AnchorRetainedSourcesSchema.safeParse(input.retainedSources);if(!parsed.success)fail('INVALID_INPUT','retained source choices');
  const retainedEntries=parsed.data,retained=new Set(retainedEntries.map(value=>key(value.pin))),used=new Set<string>(),history=new Map<string,AnchorSourceHistoryRecord[]>();
  const collections={anchors:head.anchors,anchor_views:head.anchor_views,assets:head.assets,panels:head.panels,shots:head.shots,scenes:head.scenes,locations:head.locations,characters:head.characters,lines:head.lines};
  if(retained.size){
    let count=0;
    for(const row of input.history){
      if(!Object.hasOwn(collections,row.collection))continue;if(++count>100_000)fail('INPUT_LIMIT','retained native history directory');
      if(!Number.isSafeInteger(row.snapshot_revision)||row.snapshot_revision<1||row.snapshot_revision>head.revision.number)fail('INVALID_GRAPH','retained native history snapshot');
      const identity=key({collection:row.collection as Collection,id:row.object_id,version:row.version}),rows=history.get(identity)??[];rows.push(row);history.set(identity,rows);
    }
  }
  const current={anchors:new Map(head.anchors.map(row=>[row.id,row])),anchor_views:new Map(head.anchor_views.map(row=>[row.id,row])),assets:new Map(head.assets.map(row=>[row.id,row])),panels:new Map(head.panels.map(row=>[row.id,row])),shots:new Map(head.shots.map(row=>[row.id,row])),scenes:new Map(head.scenes.map(row=>[row.id,row])),locations:new Map(head.locations.map(row=>[row.id,row])),characters:new Map(head.characters.map(row=>[row.id,row])),lines:new Map(head.lines.map(row=>[row.id,row]))};
  function read<S extends z.ZodType>(schema:S,pin:AnchorSourcePin,inherited=false):{value:z.infer<S>;retained:boolean}{
    const identity=key(pin),explicit=retained.has(identity);if(explicit)used.add(identity);const keep=inherited||explicit;
    const latest=current[pin.collection].get(pin.id);if(!latest)fail('NOT_FOUND',`retained source identity ${pin.id}`);
    let value:z.infer<S>;
    if(latest.version===pin.version){
      const captured=schema.safeParse(latest);if(!captured.success)fail('INVALID_GRAPH','current native source shape');value=captured.data;
      if(!keep)input.onCurrent({id:pin.id,version:pin.version});
    }else{
      if(!keep)fail('STALE_SOURCE',`${pin.id} v${pin.version} requires an explicit retained source choice`);
      const rows=history.get(identity);if(!rows?.length)fail('NOT_FOUND','exact retained source history');
      let selected:z.infer<S>|undefined;let signature:string|undefined;
      for(const row of rows){
        if(row.value===null||row.value['id']!==pin.id||row.value['version']!==pin.version)fail('INVALID_GRAPH','retained history identity or deletion record');
        const captured=schema.safeParse(row.value);if(!captured.success)fail('INVALID_GRAPH','retained native source shape');
        const next=JSON.stringify(captured.data);if(signature!==undefined&&signature!==next)fail('INVALID_GRAPH','contradictory retained source version');signature=next;selected=captured.data;
      }
      if(selected===undefined)fail('NOT_FOUND','retained native source value');value=selected;
    }
    return {value,retained:keep};
  }
  function asset(ref:AnchorAsset|null,inherited=false,expected?:'image'|'audio'){
    if(!ref)return;
    const {value}=read(Asset,{collection:'assets',id:ref.assetId,version:ref.assetVersion},inherited);
    if(value.status!=='ready'||value.media_type!==ref.mediaType||expected!==undefined&&value.media_type!==expected||value.file.sha256!==ref.sha256)fail('INVALID_GRAPH','exact retained media declaration, type or SHA-256');
    return value;
  }
  function root(ref:{id:string;version:number},inherited=false){
    const result=read(NativeAnchorSchema,{collection:'anchors',...ref},inherited);asset(result.value.asset,result.retained,result.value.kind==='voice'?'audio':'image');production(result.value,result.retained);return result.value;
  }
  function scene(spec:SceneAnchorSpec,inherited=false){
    const original=read(StoryboardPackageV09.shape.scenes.element,{collection:'scenes',...spec.scene},inherited).value;
    const location=read(StoryboardPackageV09.shape.locations.element,{collection:'locations',...spec.location},inherited).value;
    const issue=sceneAnchorContextIssue(spec,original,location);if(issue)fail('INVALID_GRAPH',issue);
    return {scene:original,location};
  }
  function production(value:{kind:string;production?:AnchorProduction|undefined},inherited=false){
    const issue=anchorProductionKindIssue(value);if(issue)fail('INVALID_GRAPH',issue);
    if(value.production?.kind==='scene')return scene(value.production,inherited);
    if(value.production?.kind==='voice'){
      const spec=value.production;if(spec.character)character(spec.character,inherited);
      if(spec.source.kind==='cloned')asset(spec.source.referenceAudio,inherited,'audio');
    }
  }
  function character(ref:{id:string;version:number},inherited=false){return read(StoryboardPackageV09.shape.characters.element,{collection:'characters',id:ref.id,version:ref.version},inherited).value;}
  function line(ref:{id:string;version:number},inherited=false){return read(StoryboardPackageV09.shape.lines.element,{collection:'lines',id:ref.id,version:ref.version},inherited).value;}
  function view(ref:{id:string;version:number},inherited=false){
    const result=read(NativeAnchorViewSchema,{collection:'anchor_views',id:ref.id,version:ref.version},inherited),original=root(result.value.root,result.retained);
    const issue=sceneViewRootIssue(result.value,original)??voiceViewRootIssue(result.value,original);if(issue)fail('INVALID_GRAPH',issue);asset(result.value.asset,result.retained,original.kind==='voice'?'audio':'image');return result.value;
  }
  function material(ref:{kind:'anchor'|'derived_view';id:string;version:number}){
    if(ref.kind==='anchor')root(ref);else view(ref);
  }
  function target(ref:{kind:'panel'|'shot';id:string;version:number}){
    if(ref.kind==='panel')read(StoryboardPackageV09.shape.panels.element,{collection:'panels',id:ref.id,version:ref.version});
    else read(StoryboardPackageV09.shape.shots.element,{collection:'shots',id:ref.id,version:ref.version});
  }
  function assertUsed(){if(retainedEntries.some(value=>!used.has(key(value.pin))))fail('INVALID_INPUT','unused retained source choice');}
  return {asset,root,view,material,target,scene,production,character,line,assertUsed};
}
