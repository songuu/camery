import {outlineDependencyIssues} from '@camery/ir';
import type {ScreenplaySourceView} from '@camery/script/screenplay/node';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import type {ScreenplayProductionIntent} from './screenplay-production-contracts.js';

/** The repository has established actual adoption; this projects a complete prefix without inventing native identities. */
export function projectScreenplayProductionEpisodes(view:ScreenplaySourceView,episodeCount:number){
  const {head,context}=view,fail=(detail:string):never=>{throw new ProjectApplicationError('CONFLICT','screenplay production '+detail);};
  if(head.schema_version!=='0.7.0-draft'&&head.schema_version!=='0.8.0-draft'&&head.schema_version!=='0.9.0-draft')return fail('outline schema');
  if(head.revision.status!=='adopted'||head.package_id!==context.packageId||head.project.id!==context.projectId||head.revision.number!==context.snapshotRevision)return fail('actual adopted source head');
  const prefix=context.nativeContext.episodes.slice(0,episodeCount);
  if(!Number.isInteger(episodeCount)||episodeCount<1||episodeCount>100||prefix.length!==episodeCount||context.episode.number!==1||context.episode.id!==prefix[0]!.id)return fail('first episode prefix');
  const matches=head.adaptation_plans.filter(row=>row.id===context.outline.plan.id&&row.version===context.outline.plan.version);
  if(matches.length!==1)return fail('adopted outline plan');const plan=matches[0]!;
  if(plan.source.source_digest!==context.outline.sourceDigest||plan.brief.episode_count<episodeCount||plan.episodes.length<episodeCount)return fail('complete original outline');
  const owners=new Set([plan.id]),beats=new Map(head.outline_beats.map(row=>[row.id,row])),planBeats=new Map(plan.beats.map(ref=>[ref.id,ref.version]));
  const episodes:ScreenplayProductionIntent['episodes']=prefix.map((episode,index)=>{
    if(episode.number!==index+1)return fail('native episode order');
    const native=head.episodes.filter(row=>row.id===episode.id&&row.version===episode.version);if(native.length!==1)return fail('native episode version');
    const rows=head.outline_episode_plans.filter(row=>row.episode_id===episode.id);if(rows.length!==1)return fail('unique episode plan');const row=rows[0]!,ref=plan.episodes[index]!;
    if(row.number!==episode.number||row.adaptation_plan.id!==plan.id||row.adaptation_plan.version!==plan.version||row.id!==ref.id||row.version!==ref.version)return fail('owned episode plan order');
    owners.add(row.id);
    for(const ref of row.beats){const beat=beats.get(ref.id);if(!beat||beat.version!==ref.version||planBeats.get(ref.id)!==ref.version||beat.adaptation_plan.id!==plan.id||beat.adaptation_plan.version!==plan.version||beat.episode_number!==episode.number)return fail('owned episode beat');owners.add(beat.id);}
    return {...episode,episodePlan:{id:row.id,version:row.version}};
  });
  if(outlineDependencyIssues(head).some(issue=>owners.has(issue.objectId)))return fail('complete outline dependency freshness');
  return episodes;
}
