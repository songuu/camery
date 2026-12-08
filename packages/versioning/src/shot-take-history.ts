import {Asset,Segment} from '@camery/ir';
import {NativeShotTakeSchema,isPlannedShotTake,shotTakeSourceIssues} from '@camery/ir/shot-take';
import {VersioningError} from './errors.js';
import {jsonSignature,objects} from './objects.js';
import type {VersionState} from './types.js';
function fail(where:string,message:string):never{throw new VersioningError('TAKE_HISTORY',where,message);}

/** Source pins survive a newer segment or asset only when their exact original body exists in owned immutable history. */
export function assertShotTakeHistory(state:VersionState,proposed:VersionState['head'],transientTakes:readonly Record<string,unknown>[]=[]):void{
  if(proposed.schema_version!=='0.9.0-draft')return;
  const values=new Map<string,Record<string,unknown>>(),takeIds=new Set<string>(),key=(collection:string,id:string,version:number)=>JSON.stringify([collection,id,version]);
  const add=(collection:string,id:string,version:number,value:Record<string,unknown>)=>{
    const k=key(collection,id,version),before=values.get(k);if(before&&jsonSignature(before)!==jsonSignature(value))fail('/shot_takes','One exact source version has contradictory historical bodies');values.set(k,value);
  };
  for(const row of state.revisions)if(row.value){if(row.collection==='segments'||row.collection==='assets')add(row.collection,row.object_id,row.version,row.value);if(row.collection==='shot_takes'){const parsed=NativeShotTakeSchema.safeParse(row.value);if(parsed.success&&parsed.data.id===row.object_id&&parsed.data.version===row.version)takeIds.add(row.object_id);}}
  for(const pkg of [state.head,proposed])for(const [id,row] of objects(pkg)){if(row.collection==='segments'||row.collection==='assets')add(row.collection,id,row.value.version,row.value);if(row.collection==='shot_takes')takeIds.add(id);}
  const rememberTransient=(value:Record<string,unknown>)=>{const parsed=NativeShotTakeSchema.safeParse(value);if(!parsed.success)fail('/shot_take_lineage','A trusted intermediate take has an invalid body');takeIds.add(parsed.data.id);};
  // Only actual adopted receipts and the current trusted evaluator can supply intermediate bodies.
  const adopted=new Set(state.adoptions.map(row=>row.change_set_id));for(const change of state.changes)if(change.status==='adopted'&&adopted.has(change.request.id))for(const value of change.transient_takes??[])rememberTransient(value);
  for(const value of transientTakes)rememberTransient(value);
  for(const row of proposed.shot_take_lineage??[])for(const id of [...row.from_ids,...row.to_ids])if(!takeIds.has(id))fail('/shot_take_lineage','A replacement identity needs an actual take body in current or owned immutable history');
  for(const take of proposed.shot_takes){
    const where='/shot_takes/'+take.id,segment=Segment.safeParse(values.get(key('segments',take.segment_revision_id.id,take.segment_revision_id.version))),shot=proposed.shots.find(row=>row.id===take.shot_id);
    if(!segment.success||!shot)fail(where,'Exact pinned segment or owning shot declaration is unavailable');
    const asset=isPlannedShotTake(take)?null:Asset.safeParse(values.get(key('assets',take.media_asset_id.id,take.media_asset_id.version)));
    if(asset&&!asset.success)fail(where+'/media_asset_id','Exact pinned media declaration is unavailable');
    for(const issue of shotTakeSourceIssues(take,shot,segment.data,asset?.success?asset.data:null))fail(where+'/'+issue.field,issue.message);
  }
}
