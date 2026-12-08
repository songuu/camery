import {BlockingPlanSchema,BlockingPlanError,type BlockingPlan} from '@camery/ir/blocking-plan';
import {assertShotBlockingSource} from '@camery/ir/shot-blocking-source';
import {VersioningError} from './errors';
import {jsonSignature} from './objects';
import {assertBlockingSources} from './blocking-history.js';
import type {VersionState} from './types';

const key=(id:string,version:number)=>JSON.stringify([id,version]);
function fail(where:string,message:string):never{throw new VersioningError('SHOT_BLOCKING_HISTORY',where,message);}
/** Shot bindings consume an already adopted layout, never a candidate preview or whichever layout is newest. */
export function assertShotBlockingHistory(state:VersionState,proposed:VersionState['head']):void{
  if(proposed.schema_version!=='0.9.0-draft')return;const shots=proposed.shots.filter(row=>row.blocking);if(!shots.length)return;
  const records=new Map<string,BlockingPlan>();
  const remember=(id:string,version:number,input:unknown)=>{const parsed=BlockingPlanSchema.safeParse(input);if(!parsed.success||parsed.data.id!==id||parsed.data.version!==version)fail('/blocking_plans/'+id,'Exact adopted layout has invalid stored identity or shape');const identity=key(id,version),previous=records.get(identity);if(previous&&jsonSignature(previous)!==jsonSignature(parsed.data))fail('/blocking_plans/'+id,'One exact adopted layout version has contradictory stored values');records.set(identity,parsed.data);};
  for(const row of state.revisions)if(row.collection==='blocking_plans'&&row.value)remember(row.object_id,row.version,row.value);
  if(state.head.schema_version==='0.9.0-draft')for(const row of state.head.blocking_plans??[])remember(row.id,row.version,row);
  const used=new Map<string,BlockingPlan>(),groups=new Map<string,typeof shots>();
  for(const shot of shots){const pin=shot.blocking!.plan,identity=key(pin.id,pin.version),plan=records.get(identity);if(!plan)fail('/shots/'+shot.id+'/blocking/plan','Exact previously adopted layout is absent from owned history');used.set(identity,plan);const group=groups.get(identity)??[];group.push(shot);groups.set(identity,group);}
  assertBlockingSources(state,[...used.values()],(plan,source)=>{for(const shot of groups.get(key(plan.id,plan.version))??[])try{assertShotBlockingSource(shot,plan,source);}catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;fail('/shots/'+shot.id+'/blocking',problem.message);}});
}
