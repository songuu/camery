import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {rhythmPlanSourceMatches,type RhythmPlan} from '@camery/ir/rhythm-plan';
import {visitOwnedSourceHistory} from './source-history.js';
import {VersioningError} from './errors';
import type {VersionState} from './types';

const collections=['episodes','renditions','scenes','shots'] as const;
const Source=StoryboardPackageV09.pick({episodes:true,renditions:true,scenes:true,shots:true});
function fail(where:string,message:string):never{throw new VersioningError('RHYTHM_HISTORY',where,message);}
/** Prove every relative marker against its complete owned original shot/scene/episode/video source. */
export function assertRhythmHistory(state:VersionState,proposed:VersionState['head']){
  if(proposed.schema_version!=='0.9.0-draft'||!proposed.rhythm_plans?.length)return;const old=new Map(state.head.schema_version==='0.9.0-draft'?(state.head.rhythm_plans??[]).map(row=>[row.id,row]):[]),groups=new Map<number,RhythmPlan[]>();
  for(const plan of proposed.rhythm_plans){const basis=plan.basedOn,previous=old.get(plan.id);if(basis.projectId!==state.head.project.id||basis.packageId!==state.head.package_id)fail('/rhythm_plans/'+plan.id,'Rhythm source belongs to another project or package');if(previous&&(previous.basedOn.episode.id!==basis.episode.id||previous.basedOn.rendition.id!==basis.rendition.id))fail('/rhythm_plans/'+plan.id,'A rhythm plan identity cannot move to another episode/video scope');const rows=groups.get(basis.snapshotRevision)??[];rows.push(plan);groups.set(basis.snapshotRevision,rows);}
  visitOwnedSourceHistory(state,collections,[...groups.keys()],(revision,rows)=>{const source=Source.safeParse(rows);if(!source.success)fail('/history/'+revision,'Original rhythm source has invalid native shape');for(const plan of groups.get(revision)??[])if(!rhythmPlanSourceMatches(plan,source.data))fail('/rhythm_plans/'+plan.id+'/basedOn','Original scope, complete marked-shot/parent read set or marker bounds differ from owned history');},fail);
}
