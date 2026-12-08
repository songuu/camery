import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {DirectorPlanError,type DirectorPlan} from '@camery/ir/director-plan';
import {collectDirectorSceneSource,directorPlanSourceMatches} from '@camery/ir/director-plan-source';
import {VersioningError} from './errors';
import {visitOwnedSourceHistory} from './source-history.js';
import type {VersionState} from './types';

const collections=['scenes','episodes','beats','lines','characters'] as const;
const SourceSchema=StoryboardPackageV09.pick({scenes:true,episodes:true,beats:true,lines:true,characters:true});
function fail(where:string,message:string):never{throw new VersioningError('DIRECTOR_HISTORY',where,message);}
/** Prove exact owned director sources, including historical versions consumed by a later native object. */
export function assertDirectorSources(state:VersionState,plans:readonly DirectorPlan[]):void{
  if(!plans.length)return;const grouped=new Map<number,DirectorPlan[]>();
  for(const plan of plans){const basis=plan.basedOn;if(basis.projectId!==state.head.project.id||basis.packageId!==state.head.package_id)fail('/director_plans/'+plan.id+'/basedOn','Director source belongs to another package or project');const group=grouped.get(basis.snapshotRevision)??[];group.push(plan);grouped.set(basis.snapshotRevision,group);}
  visitOwnedSourceHistory(state,collections,[...grouped.keys()],(revision,rows)=>{
    const parsed=SourceSchema.safeParse(rows);if(!parsed.success)fail('/history/'+revision,'Complete original scene source has an invalid native shape');
    for(const plan of grouped.get(revision)??[]){const where='/director_plans/'+plan.id+'/basedOn';try{if(!directorPlanSourceMatches(plan,collectDirectorSceneSource(parsed.data,plan.basedOn.scene.id)))fail(where,'Source scene, parent episode and complete original membership/version read set differ from owned history');}catch(problem){if(!(problem instanceof DirectorPlanError))throw problem;fail(where,problem.message);}}
  },fail);
}
export function assertDirectorHistory(state:VersionState,proposed:VersionState['head']):void{
  if(proposed.schema_version!=='0.9.0-draft'||!proposed.director_plans?.length)return;
  const previous=state.head.schema_version==='0.9.0-draft'?new Map((state.head.director_plans??[]).map(row=>[row.id,row])):new Map<string,DirectorPlan>();
  for(const plan of proposed.director_plans){const before=previous.get(plan.id);if(before&&before.basedOn.scene.id!==plan.basedOn.scene.id)fail('/director_plans/'+plan.id,'A director identity cannot move to another scene');}
  assertDirectorSources(state,proposed.director_plans);
}
