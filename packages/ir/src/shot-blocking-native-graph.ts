import type {StoryboardPackageV09} from './anchor-native-schema.js';
import type {Issue} from './legacy/v05-validate.js';
import {BlockingPlanError} from './blocking-plan.js';
import {collectBlockingSource,blockingSourceMatches} from './blocking-source.js';
import {assertShotBlockingSource} from './shot-blocking-source.js';

/** Old bindings retain their pinned layout and image declarations; only owned history can prove old versions. */
export function validateShotBlockingNativeGraph(pkg:StoryboardPackageV09):{errors:Issue[];warnings:Issue[]}{
  const errors:Issue[]=[],warnings:Issue[]=[],plans=new Map((pkg.blocking_plans??[]).map(row=>[row.id,row]));
  for(const [index,shot] of pkg.shots.entries()){
    const binding=shot.blocking;if(!binding)continue;const where=`/shots/${index}/blocking`,plan=plans.get(binding.plan.id);
    if(!shot.camera_placement_id){errors.push({code:'SHOT_BLOCKING_CAMERA',where,message:'A bound shot requires its camera placement identity'});continue;}
    if(!plan||plan.version!==binding.plan.version){warnings.push({code:'STALE_SHOT_BLOCKING_SOURCE',where,message:'Pinned adopted layout is not the current active layout version'});continue;}
    if(shot.scene_id!==plan.basedOn.scene.id){errors.push({code:'SHOT_BLOCKING_SCENE',where,message:'Shot and pinned layout must belong to the same scene'});continue;}
    let source:ReturnType<typeof collectBlockingSource>;
    try{source=collectBlockingSource(pkg,plan.basedOn);}catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;warnings.push({code:'STALE_SHOT_BLOCKING_SOURCE',where,message:problem.message});continue;}
    if(!blockingSourceMatches(plan,source)){warnings.push({code:'STALE_SHOT_BLOCKING_SOURCE',where,message:'Pinned layout source members or versions changed'});continue;}
    try{assertShotBlockingSource(shot,plan,source);}catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;errors.push({code:'SHOT_BLOCKING_REFERENCE',where,message:problem.message});}
  }
  return {errors,warnings};
}
