import type {StoryboardPackageV09} from './anchor-native-schema.js';
import type {Issue} from './legacy/v05-validate.js';
import {BlockingPlanError,BLOCKING_PLAN_BYTES} from './blocking-plan.js';
import {collectBlockingSource,blockingSourceMatches} from './blocking-source.js';

/** Current declarations only. Exact original source membership is proved by the native history write boundary. */
export function validateBlockingNativeGraph(pkg:StoryboardPackageV09):{errors:Issue[];warnings:Issue[]}{
  const errors:Issue[]=[],warnings:Issue[]=[],scenes=new Set<string>(),occupied=new Set([pkg.package_id,pkg.project.id]);
  const error=(code:string,where:string,message:string)=>errors.push({code,where,message});
  for(const values of Object.values(pkg))if(Array.isArray(values))for(const row of values)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);
  for(const location of pkg.locations)for(const spot of location.spots)occupied.add(spot.id);
  for(const [index,plan] of (pkg.blocking_plans??[]).entries()){
    const where=`/blocking_plans/${index}`,b=plan.basedOn;
    if(scenes.has(b.scene.id))error('DUPLICATE_BLOCKING_PLAN',where,'A scene has one active blocking plan identity');scenes.add(b.scene.id);
    if(b.projectId!==pkg.project.id||b.packageId!==pkg.package_id||b.snapshotRevision>pkg.revision.number)error('BLOCKING_SOURCE_SCOPE',where+'/basedOn','Blocking source must belong to this package and an existing snapshot');
    if(new TextEncoder().encode(JSON.stringify(plan)).byteLength>BLOCKING_PLAN_BYTES)error('BLOCKING_INPUT_LIMIT',where,'Complete blocking plan exceeds its byte budget');
    for(const [position,camera] of plan.layout.cameras.entries()){if(occupied.has(camera.id))error('DUPLICATE_BLOCKING_CAMERA',`${where}/layout/cameras/${position}/id`,'A camera identity cannot collide with any other native object, spot or camera');occupied.add(camera.id);}
    try{const source=collectBlockingSource(pkg,b);if(!blockingSourceMatches(plan,source)||source.director.basedOn.projectId!==pkg.project.id||source.director.basedOn.packageId!==pkg.package_id||source.director.basedOn.snapshotRevision>b.snapshotRevision){if(b.snapshotRevision===pkg.revision.number)error('BLOCKING_SOURCE_MEMBERSHIP',where+'/basedOn','Current source must contain the complete original blocking membership');else warnings.push({code:'STALE_BLOCKING_SOURCE',where:where+'/basedOn',message:'Pinned blocking source differs from current members or versions'});}}
    catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;if(b.snapshotRevision===pkg.revision.number)error(problem.code==='INPUT_LIMIT'?'BLOCKING_INPUT_LIMIT':'BLOCKING_SOURCE_MEMBERSHIP',where+'/basedOn',problem.message);else warnings.push({code:'STALE_BLOCKING_SOURCE',where:where+'/basedOn',message:problem.message});}
  }
  if(new TextEncoder().encode(JSON.stringify(pkg.blocking_plans??[])).byteLength>8_388_608)error('BLOCKING_INPUT_LIMIT','/blocking_plans','Complete native blocking collection exceeds 8 MiB');
  return {errors,warnings};
}
