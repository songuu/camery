import {NativeAnchorSchema,NativeAnchorViewSchema,NativeAnchorBindingSchema,StoryboardPackageV09,ANCHOR_NATIVE_SCHEMA_VERSION} from '@camery/ir';
import type {StoryboardPackageV09 as NativePackage} from '@camery/ir';
import type {AnchorUsagePin,AnchorUsageDependencyPin,AnchorUsageObservation,AnchorUsageItem,AnchorUsageSummary} from '@camery/ir/anchor-native-usage';
import {assertAnchorHistory} from './anchor-history.js';
import {VersioningError} from './errors.js';
import {objects,jsonSignature} from './objects.js';
import type {VersionState} from './types.js';

type Collection=AnchorUsagePin['collection'];
type RecordValue={pin:AnchorUsagePin;value:Record<string,unknown>;at:number;proposed:boolean};
type Frame={rows:Map<string,AnchorUsageObservation>;unresolved:number;legacy:number};
const LIMITS={versions:100_000,relations:250_000,paths:200_000};
const pinKey=(pin:AnchorUsageDependencyPin)=>JSON.stringify([pin.collection,pin.id,pin.version]);
const nodeKey=(collection:string,id:string)=>collection+':'+id;
const relevant=new Set(['anchors','anchor_views','anchor_bindings','panels','shots']);
function fail(code:string,where:string,message:string):never{throw new VersioningError(code,where,message);}
function pin(collection:Collection,id:string,version:number):AnchorUsagePin{return {collection,id,version};}

/** Native bindings are distinct usage paths. Merging them through a shared panel would invent current uses from old bindings. */
export function readNativeAnchorUsage(state:VersionState,rootId:string,rootVersion:number,candidateId?:string){
  if(state.head.schema_version!==ANCHOR_NATIVE_SCHEMA_VERSION)fail('SCHEMA_UPGRADE_REQUIRED','/anchors','Typed native usage requires v09');
  const base=state.head,records=new Map<string,RecordValue>();let relations=0;
  const add=(row:RecordValue)=>{
    if(!relevant.has(row.pin.collection))return;
    const identity=pinKey(row.pin),before=records.get(identity);
    if(before){if(jsonSignature(before.value)!==jsonSignature(row.value))fail('ANCHOR_HISTORY','/usage','One exact native version has contradictory values');return;}
    if(row.value['id']!==row.pin.id||row.value['version']!==row.pin.version)fail('ANCHOR_HISTORY','/usage','Historical identity differs from its original native record');
    records.set(identity,row);if(records.size>LIMITS.versions)fail('INPUT_LIMIT','/usage','Native usage version directory exceeds its complete processing budget');
  };
  for(const row of state.revisions)if(row.value&&relevant.has(row.collection))add({pin:pin(row.collection as Collection,row.object_id,row.version),value:row.value,at:row.snapshot_revision,proposed:false});
  for(const [id,row] of objects(base))if(relevant.has(row.collection))add({pin:pin(row.collection as Collection,id,row.value.version),value:row.value,at:base.revision.number,proposed:false});
  const beforeRecords=[...records.values()];
  let preview:NativePackage|null=null;
  if(candidateId){
    const candidate=state.changes.find(change=>change.request.id===candidateId);
    if(!candidate||candidate.status!=='candidate'||!candidate.preview)fail('NOT_FOUND','/candidateId','Impact requires an actual live native candidate with a content preview');
    if(candidate.prepared_from_revision!==base.revision.number)fail('CONFLICT','/candidateId','The stored candidate preview belongs to another adopted snapshot');
    const parsed=StoryboardPackageV09.safeParse(candidate.preview);if(!parsed.success)fail('CONFLICT','/candidateId','Impact candidate uses another native schema');
    preview=parsed.data;
    if(preview.project.id!==base.project.id||preview.package_id!==base.package_id||preview.revision.status!=='candidate'||preview.revision.number!==base.revision.number+1)fail('CONFLICT','/candidateId','Candidate preview is not bound to the same project and next snapshot');
    assertAnchorHistory(state,preview);
    for(const [id,row] of objects(preview))if(relevant.has(row.collection))add({pin:pin(row.collection as Collection,id,row.value.version),value:row.value,at:preview.revision.number,proposed:true});
  }
  if(!records.has(pinKey(pin('anchors',rootId,rootVersion))))fail('NOT_FOUND','/rootVersion','The exact root version is absent from native history');
  const upgrades=new Set(state.changes.filter(change=>change.request.schema_version===ANCHOR_NATIVE_SCHEMA_VERSION&&change.request.ops.some(op=>op.op==='upgrade_schema')).map(change=>change.request.id));
  const upgradeAt=state.adoptions.filter(value=>upgrades.has(value.change_set_id)).map(value=>value.to_revision);
  const nativeStart=upgradeAt.length?upgradeAt.reduce((minimum,value)=>Math.min(minimum,value),base.revision.number):beforeRecords.reduce((minimum,row)=>Math.min(minimum,row.at),base.revision.number);
  const rootRecords=new Map<string,ReturnType<typeof NativeAnchorSchema.parse>>(),viewRecords=new Map<string,ReturnType<typeof NativeAnchorViewSchema.parse>>();
  function root(ref:AnchorUsagePin){const identity=pinKey(ref),cached=rootRecords.get(identity);if(cached)return cached;const parsed=NativeAnchorSchema.safeParse(records.get(identity)?.value);if(!parsed.success)fail('ANCHOR_HISTORY','/usage','Exact native root facts are missing');rootRecords.set(identity,parsed.data);return parsed.data;}
  function view(ref:AnchorUsagePin){const identity=pinKey(ref),cached=viewRecords.get(identity);if(cached)return cached;const parsed=NativeAnchorViewSchema.safeParse(records.get(identity)?.value);if(!parsed.success)fail('ANCHOR_HISTORY','/usage','Exact native view facts are missing');viewRecords.set(identity,parsed.data);return parsed.data;}
  const dependencies=new Map<string,AnchorUsageDependencyPin[]>();
  function rootDependencies(ref:AnchorUsagePin):AnchorUsageDependencyPin[]{
    const value=root(ref),spec=value.production;
    if(spec?.kind==='scene')return [ref,{collection:'scenes',...spec.scene},{collection:'locations',...spec.location}];
    if(spec?.kind==='voice'){
      const result:AnchorUsageDependencyPin[]=[ref];if(spec.character)result.push({collection:'characters',...spec.character});
      if(spec.source.kind==='cloned')result.push({collection:'assets',id:spec.source.referenceAudio.assetId,version:spec.source.referenceAudio.assetVersion});
      if(value.asset)result.push({collection:'assets',id:value.asset.assetId,version:value.asset.assetVersion});return result;
    }
    return [ref];
  }
  function material(ref:AnchorUsagePin):AnchorUsageDependencyPin[]{
    const identity=pinKey(ref),cached=dependencies.get(identity);if(cached)return cached;
    let result:AnchorUsageDependencyPin[];
    if(ref.collection==='anchors')result=rootDependencies(ref);
    else if(ref.collection==='anchor_views'){const value=view(ref),source=pin('anchors',value.root.id,value.root.version);result=[ref,...rootDependencies(source)];}
    else fail('ANCHOR_HISTORY','/usage','Material refs require a root or derived view');
    dependencies.set(identity,result);return result;
  }
  const shotTimelines=new Map<string,Array<{at:number;version:number;record:RecordValue|null}>>();
  const shotEvent=(id:string,at:number,version:number,record:RecordValue|null)=>{const rows=shotTimelines.get(id)??[];rows.push({at,version,record});shotTimelines.set(id,rows);};
  for(const record of records.values())if(record.pin.collection==='shots')shotEvent(record.pin.id,record.at,record.pin.version,record);
  for(const row of state.revisions)if(row.collection==='shots'&&row.value===null)shotEvent(row.object_id,row.snapshot_revision,row.version,null);
  if(preview){const remaining=new Set(preview.shots.map(row=>row.id));for(const shot of base.shots)if(!remaining.has(shot.id))shotEvent(shot.id,preview.revision.number,Number.MAX_SAFE_INTEGER,null);}
  for(const rows of shotTimelines.values())rows.sort((a,b)=>a.at-b.at||a.version-b.version);
  const shotAt=(id:string,at:number)=>{const rows=shotTimelines.get(id)??[];let left=0,right=rows.length;while(left<right){const middle=(left+right)>>>1;if(rows[middle]!.at<=at)left=middle+1;else right=middle;}return rows[left-1]?.record??null;};
  function build(head:NativePackage,source:RecordValue[]):Frame{
    const heads=new Map<string,number>();for(const [id,row] of objects(head))if(relevant.has(row.collection)||row.collection==='scenes'||row.collection==='locations'||row.collection==='characters'||row.collection==='assets')heads.set(nodeKey(row.collection,id),row.value.version);
    const roots=new Set<string>();for(const record of source)if(record.pin.collection==='anchors')roots.add(record.pin.id);
    const currentShot=new Map(head.shots.map(row=>[row.id,row])),rows=new Map<string,AnchorUsageObservation>();let unresolved=0,legacy=0;
    const isHead=(ref:AnchorUsageDependencyPin)=>heads.get(nodeKey(ref.collection,ref.id))===ref.version;
    function put(key:string,node:AnchorUsagePin,record:RecordValue,deps:AnchorUsageDependencyPin[],via:AnchorUsagePin[],currentUsage:boolean,label:string){
      const unique=new Map(deps.map(ref=>[pinKey(ref),ref])),versions=[...new Set([...unique.values()].filter(ref=>ref.collection==='anchors'&&ref.id===rootId).map(ref=>ref.version))].sort((a,b)=>a-b);
      if(!versions.length)return;relations+=unique.size;if(relations>LIMITS.relations)fail('INPUT_LIMIT','/usage','Complete native usage relationship budget exceeded');
      const stale=[...unique.values()].filter(ref=>!isHead(ref)).map(ref=>({pin:ref,currentVersion:heads.get(nodeKey(ref.collection,ref.id))??null}));
      if(versions.length>128||stale.length>256)fail('INPUT_LIMIT','/usage','A complete usage path exceeds its version or stale-reason response budget');
      const previous=rows.get(key);
      if(previous){previous.currentUsage=previous.currentUsage||currentUsage;return;}
      rows.set(key,{node,label,currentObjectHead:isHead(node),currentUsage,declaredAt:record.at,proposed:record.proposed,rootVersions:versions,via,stale});
      if(rows.size>LIMITS.paths)fail('INPUT_LIMIT','/usage','Complete native usage path budget exceeded');
    }
    for(const record of source){
      if(record.pin.collection==='anchor_views'){
        const value=view(record.pin);put('view:'+pinKey(record.pin),record.pin,record,material(record.pin).filter(ref=>ref.collection!=='anchor_views'),[],isHead(record.pin),value.label);
      }else if(record.pin.collection==='anchor_bindings'){
        const parsed=NativeAnchorBindingSchema.safeParse(record.value);if(!parsed.success)fail('ANCHOR_HISTORY','/usage','Invalid native binding record');const value=parsed.data;
        const deps=value.references.flatMap(ref=>material(pin(ref.kind==='anchor'?'anchors':'anchor_views',ref.id,ref.version)));
        if(!deps.some(ref=>ref.collection==='anchors'&&ref.id===rootId))continue;
        const target=pin(value.target.kind==='panel'?'panels':'shots',value.target.id,value.target.version),targetRecord=records.get(pinKey(target));if(!targetRecord)fail('ANCHOR_HISTORY','/usage','Binding target is absent from exact native history');
        const currentTarget=isHead(record.pin)&&isHead(target);
        put('binding:'+pinKey(record.pin),record.pin,record,[...deps,target],[],currentTarget,`${value.target.kind} ${value.target.id}`);
        put('target:'+pinKey(record.pin)+':'+pinKey(target),target,record,[...deps,target],[record.pin],currentTarget,value.target.kind==='panel'?'关键帧取用':'镜头取用');
        if(target.collection==='panels'){
          const panel=StoryboardPackageV09.shape.panels.element.safeParse(targetRecord.value);if(!panel.success)fail('ANCHOR_HISTORY','/usage','Invalid historical panel target');
          const oldOwner=shotAt(panel.data.shot_id,record.at),owner=currentTarget?currentShot.get(panel.data.shot_id):undefined;
          if(oldOwner)put('owner:'+pinKey(record.pin)+':'+pinKey(target)+':'+pinKey(oldOwner.pin),oldOwner.pin,record,[...deps,target],[record.pin,target],!!owner&&owner.version===oldOwner.pin.version,'关键帧所属镜头');else if(deps.some(ref=>ref.collection==='anchors'&&ref.id===rootId&&ref.version===rootVersion))unresolved++;
          if(owner){const ownerPin=pin('shots',owner.id,owner.version);put('owner:'+pinKey(record.pin)+':'+pinKey(target)+':'+pinKey(ownerPin),ownerPin,record,[...deps,target],[record.pin,target],true,'关键帧所属当前镜头');}
        }
      }else if(record.pin.collection==='shots'){
        if(record.at<nativeStart&&!isHead(record.pin)){legacy++;continue;}
        const parsed=StoryboardPackageV09.shape.shots.element.safeParse(record.value);if(!parsed.success)fail('ANCHOR_HISTORY','/usage','Invalid native shot record');
        const deps=(parsed.data.anchor_refs??[]).flatMap(ref=>material(pin(roots.has(ref.id)?'anchors':'anchor_views',ref.id,ref.version)));
        if(deps.length)put('shot:'+pinKey(record.pin),record.pin,record,deps,[],isHead(record.pin),'镜头直接锚点引用');
      }
    }
    return {rows,unresolved,legacy};
  }
  assertAnchorHistory(state,base);
  const before=build(base,beforeRecords),after=preview?build(preview,[...records.values()]):null;
  const exact=[...before.rows.entries()].filter(([,row])=>row.rootVersions.includes(rootVersion));
  const current=exact.filter(([,row])=>row.currentUsage).map(([key,before]):AnchorUsageItem=>({key,before,after:null,change:'usage'}));
  const historical=exact.filter(([,row])=>!row.currentUsage).map(([key,before]):AnchorUsageItem=>({key,before,after:null,change:'usage'}));
  const impacts:AnchorUsageItem[]=[];
  if(after)for(const key of new Set([...before.rows.keys(),...after.rows.keys()])){
    const old=before.rows.get(key)??null,next=after.rows.get(key)??null;
    const oldStale=new Set(old?.stale.map(value=>pinKey(value.pin))??[]),newStale=next?.stale.map(value=>pinKey(value.pin))??[];
    const same=oldStale.size===newStale.length&&newStale.every(value=>oldStale.has(value));
    if(old&&next&&same&&old.currentUsage===next.currentUsage&&old.currentObjectHead===next.currentObjectHead)continue;
    const change:AnchorUsageItem['change']=!old?'introduced':!next?'removed':!old.stale.length&&next.stale.length?'became_stale':old.stale.length&&!next.stale.length?'restored':!same?'stale_reasons_changed':'usage_role_changed';
    impacts.push({key,before:old,after:next,change});
  }
  const counts=(items:AnchorUsageItem[])=>{const groups={anchor_views:new Set<string>(),anchor_bindings:new Set<string>(),panels:new Set<string>(),shots:new Set<string>()};for(const item of items){const node=item.before!.node;if(node.collection!=='anchors')groups[node.collection].add(pinKey(node));}return {anchor_views:groups.anchor_views.size,anchor_bindings:groups.anchor_bindings.size,panels:groups.panels.size,shots:groups.shots.size};};
  const summary:AnchorUsageSummary={current:counts(current),historical:counts(historical),currentPaths:current.length,historicalPaths:historical.length,impactPaths:impacts.length,unresolvedHistoricalOwners:before.unresolved,legacyShotRecordsExcluded:before.legacy};
  const sort=(left:AnchorUsageItem,right:AnchorUsageItem)=>left.key<right.key?-1:left.key>right.key?1:0;
  return {current:current.sort(sort),historical:historical.sort(sort),impacts:impacts.sort(sort),summary,currentVersion:base.anchors.find(row=>row.id===rootId)?.version??null,previewRevision:preview?.revision.number??null};
}
