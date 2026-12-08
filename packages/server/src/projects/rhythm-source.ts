import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {validateAnchorNativePackage} from '@camery/ir/anchor-native-validate';
import {RHYTHM_SOURCE_BYTES,RhythmSourceSchema,type RhythmQuery} from '@camery/ir/rhythm-strip';
import type {StoredVersionState} from '@camery/versioning/node';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';

/** Collect full membership before projecting time; directory pagination is never a whole episode. */
export function collectRhythmSource(projectKey:string,stored:StoredVersionState,query:RhythmQuery){
  const parsed=StoryboardPackageV09.safeParse(stored.state.head);if(!parsed.success)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','rhythm native source');const head=parsed.data;
  if(head.project.id!==query.expectedProjectId||head.revision.status!=='adopted'||head.revision.number!==query.expectedSnapshotRevision||stored.writeVersion!==query.expectedWriteVersion)throw new ProjectApplicationError('CONFLICT','rhythm actual native dual versions');
  if(!validateAnchorNativePackage(head).valid)throw new ProjectApplicationError('INVALID_INPUT','rhythm actual native graph');
  const episode=head.episodes.find(row=>row.id===query.episode.id),rendition=head.renditions.find(row=>row.id===query.rendition.id);if(!episode||!rendition)throw new ProjectApplicationError('NOT_FOUND','rhythm actual episode / rendition');if(episode.version!==query.episode.version||rendition.version!==query.rendition.version||rendition.kind!=='video')throw new ProjectApplicationError('CONFLICT','rhythm exact video rendition and episode');
  const scenes=head.scenes.filter(row=>row.episode_id===episode.id),sceneIds=new Set(scenes.map(row=>row.id)),shots=head.shots.filter(row=>row.rendition_id===rendition.id&&sceneIds.has(row.scene_id)),outlinePlans=head.outline_episode_plans.filter(row=>row.episode_id===episode.id),outlinePlanIds=new Set(outlinePlans.map(row=>row.id)),plotUnits=head.outline_plot_units.filter(row=>row.episodes.some(ref=>outlinePlanIds.has(ref.id)));
  if(scenes.length>2000||shots.length>5000||outlinePlans.length>64||plotUnits.length>512)throw new ProjectApplicationError('INPUT_LIMIT','complete rhythm episode membership');
  const plans=(head.rhythm_plans??[]).filter(row=>row.basedOn.episode.id===episode.id&&row.basedOn.rendition.id===rendition.id),readSet=[episode,rendition,...scenes,...shots,...outlinePlans,...plotUnits,...plans].map(({id,version})=>({id,version})).toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:a.version-b.version);
  return captureProjectCommand(RhythmSourceSchema,{projectKey,projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:stored.writeVersion,packageDigest:projectCommandDigest(head,67108864,'rhythm complete adopted package'),episode,rendition,scenes,shots,outlinePlans,plotUnits,readSet,plans},'complete rhythm source',RHYTHM_SOURCE_BYTES);
}
