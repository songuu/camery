import type {StoryboardPackageV09} from './anchor-native-schema.js';
import {isPlannedShotTake,shotTakeSourceIssues} from './shot-take.js';
import type {Issue} from './legacy/v05-validate.js';

/** A newer declaration cannot prove or disprove an older pinned take source. The host proves old bodies from owned history. */
export function validateShotTakeNativeGraph(pkg:StoryboardPackageV09):{errors:Issue[];warnings:Issue[]}{
  const errors:Issue[]=[],warnings:Issue[]=[],segments=new Map(pkg.segments.map(row=>[row.id,row])),assets=new Map(pkg.assets.map(row=>[row.id,row])),shots=new Map(pkg.shots.map(row=>[row.id,row]));
  const pin=<T extends {id:string;version:number}>(ref:{id:string;version:number},rows:ReadonlyMap<string,T>,where:string):T|undefined=>{
    const row=rows.get(ref.id);if(!row){errors.push({code:'MISSING_REFERENCE',where,message:'Pinned take source identity is absent'});return;}
    if(ref.version>row.version){errors.push({code:'FUTURE_REFERENCE',where,message:'Take source pins an unknown future revision'});return;}
    if(ref.version<row.version){warnings.push({code:'STALE_TAKE_SOURCE',where,message:'Take retains its old source revision; new source must be selected explicitly'});return;}
    return row;
  };
  for(const [index,take] of pkg.shot_takes.entries()){
    const where=`/shot_takes/${index}`,shot=shots.get(take.shot_id),segment=pin(take.segment_revision_id,segments,where+'/segment_revision_id'),asset=isPlannedShotTake(take)?null:pin(take.media_asset_id,assets,where+'/media_asset_id');
    if(shot&&segment&&(isPlannedShotTake(take)||asset))for(const issue of shotTakeSourceIssues(take,shot,segment,asset??null))errors.push({code:issue.code,where:where+'/'+issue.field,message:issue.message});
  }
  const lineage=pkg.shot_take_lineage??[],active=new Set(pkg.shot_takes.map(row=>row.id)),retired=new Map<string,number>(),created=new Map<string,number>(),occupied=new Set([pkg.package_id,pkg.project.id]);
  for(const rows of Object.values(pkg))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);
  for(const location of pkg.locations)for(const spot of location.spots)occupied.add(spot.id);for(const plan of pkg.blocking_plans??[])for(const camera of plan.layout.cameras)occupied.add(camera.id);
  let revision=0;
  for(const [index,row] of lineage.entries()){
    const where=`/shot_take_lineage/${index}`;
    if(row.revision<revision||row.revision>pkg.revision.number)errors.push({code:'TAKE_LINEAGE',where,message:'Take lineage revisions must be ordered and not in the future'});revision=row.revision;
    for(const id of row.from_ids){if(retired.has(id)||occupied.has(id)||row.to_ids.includes(id))errors.push({code:'TAKE_LINEAGE',where,message:'A split take source retires once and cannot remain an active identity'});retired.set(id,index);}
    for(const id of row.to_ids){if(created.has(id)||occupied.has(id)&&!active.has(id))errors.push({code:'TAKE_LINEAGE',where,message:'Replacement takes require unique take identities'});created.set(id,index);}
  }
  // A destination may subsequently be removed. The host still requires its real historical take body.
  for(const [id,at] of created){const retiredAt=retired.get(id);if(retiredAt!==undefined&&retiredAt<=at)errors.push({code:'TAKE_LINEAGE',where:'/shot_take_lineage',message:'Replacement take must precede its later retirement'});}
  return {errors,warnings};
}
