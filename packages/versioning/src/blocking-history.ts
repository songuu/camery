import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {BlockingPlanError,type BlockingPlan} from '@camery/ir/blocking-plan';
import {collectBlockingSource,blockingSourceMatches} from '@camery/ir/blocking-source';
import type {DirectorPlan} from '@camery/ir/director-plan';
import {VersioningError} from './errors';
import {assertDirectorSources} from './director-history.js';
import {visitOwnedSourceHistory} from './source-history.js';
import type {VersionState} from './types';

const collections=['scenes','episodes','beats','lines','characters','locations','anchors','anchor_views','assets','director_plans'] as const;
const SourceSchema=StoryboardPackageV09.pick({scenes:true,episodes:true,beats:true,lines:true,characters:true,locations:true,anchors:true,anchor_views:true,assets:true,director_plans:true});
function fail(where:string,message:string):never{throw new VersioningError('BLOCKING_HISTORY',where,message);}
/** Prove complete original view/asset membership as well as the original director's own screenplay source. */
export function assertBlockingSources(state:VersionState,plans:readonly BlockingPlan[],visit?:(plan:BlockingPlan,source:ReturnType<typeof collectBlockingSource>)=>void):void{
  if(!plans.length)return;
  const groups=new Map<number,BlockingPlan[]>(),directors=new Map<string,DirectorPlan>();
  for(const plan of plans){const b=plan.basedOn;if(b.projectId!==state.head.project.id||b.packageId!==state.head.package_id)fail('/blocking_plans/'+plan.id+'/basedOn','Blocking source belongs to another package or project');const group=groups.get(b.snapshotRevision)??[];group.push(plan);groups.set(b.snapshotRevision,group);}
  visitOwnedSourceHistory(state,collections,[...groups.keys()],(revision,rows)=>{
    const parsed=SourceSchema.safeParse(rows);if(!parsed.success)fail('/history/'+revision,'Complete original blocking source has an invalid native shape');
    for(const plan of groups.get(revision)??[]){const where='/blocking_plans/'+plan.id+'/basedOn';try{const source=collectBlockingSource(parsed.data,plan.basedOn);if(!blockingSourceMatches(plan,source)||source.director.basedOn.projectId!==plan.basedOn.projectId||source.director.basedOn.packageId!==plan.basedOn.packageId||source.director.basedOn.snapshotRevision>revision)fail(where,'Complete original blocking membership or performer versions differ from owned source');directors.set(JSON.stringify([source.director.id,source.director.version]),source.director);visit?.(plan,source);}catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;fail(where,problem.message);}}
  },fail);
  assertDirectorSources(state,[...directors.values()]);
}
export function assertBlockingHistory(state:VersionState,proposed:VersionState['head']):void{
  if(proposed.schema_version!=='0.9.0-draft'||!proposed.blocking_plans?.length)return;
  const previous=state.head.schema_version==='0.9.0-draft'?new Map((state.head.blocking_plans??[]).map(row=>[row.id,row])):new Map<string,BlockingPlan>();
  for(const plan of proposed.blocking_plans){const before=previous.get(plan.id);if(before&&before.basedOn.scene.id!==plan.basedOn.scene.id)fail('/blocking_plans/'+plan.id,'A blocking identity cannot move to another scene');}
  assertBlockingSources(state,proposed.blocking_plans);
}
