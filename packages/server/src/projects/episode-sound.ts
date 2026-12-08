import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {EpisodeSoundQuerySchema,EpisodeSoundSourceSchema,EPISODE_SOUND_QUERY_BYTES,EPISODE_SOUND_SOURCE_BYTES,episodeSoundMatches,type EpisodeSoundQuery} from '@camery/ir/episode-sound';
import type {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema} from '@camery/ir/workbench-author-types';
import type {StoredVersionState} from '@camery/versioning/node';
import type {z} from 'zod';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';

/** Both episode and ancestry reads bind to exactly one adopted package before selecting bodies. */
export function episodeSoundHead(stored:StoredVersionState,target:z.infer<typeof WorkbenchDraftTargetSchema>,query:EpisodeSoundQuery){
  const head=captureProjectCommand(StoryboardPackageV09,stored.state.head,'episode sound adopted head',67108864);
  const packageDigest=projectCommandDigest(head,67108864,'episode sound complete package');
  if(head.revision.status!=='adopted'||head.project.id!==target.projectId||head.project.id!==query.expectedProjectId||head.revision.number!==query.expectedSnapshotRevision||stored.writeVersion!==query.expectedWriteVersion||packageDigest!==query.expectedPackageDigest)throw new ProjectApplicationError('CONFLICT','episode sound exact package and dual versions');
  const episode=head.episodes.find(row=>row.id===query.episode.id),rendition=head.renditions.find(row=>row.id===query.rendition.id);
  if(!episode||!rendition)throw new ProjectApplicationError('NOT_FOUND','episode sound selected episode and rendition');
  if(episode.version!==query.episode.version||rendition.version!==query.rendition.version||rendition.kind!=='video')throw new ProjectApplicationError('CONFLICT','episode sound exact video rendition');
  return {head,episode,rendition,source:{projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:stored.writeVersion,packageDigest}};
}
/** A single adopted head supplies complete episode membership; no file, retained audio substitution or provider call. */
export function collectEpisodeSound(stored:StoredVersionState,ownerScope:z.infer<typeof WorkbenchDraftOwnerSchema>,target:z.infer<typeof WorkbenchDraftTargetSchema>,input:unknown){
  const query=captureProjectCommand(EpisodeSoundQuerySchema,input,'episode sound query',EPISODE_SOUND_QUERY_BYTES),{head,episode,rendition,source}=episodeSoundHead(stored,target,query);
  const scenes=head.scenes.filter(row=>row.episode_id===episode.id).map(({id,version,episode_id,order_key,title})=>({id,version,episode_id,order_key,title})),sceneIds=new Set(scenes.map(row=>row.id));
  const beats=head.beats.filter(row=>sceneIds.has(row.scene_id)).map(({id,version,scene_id,order_key,kind})=>({id,version,scene_id,order_key,kind})),beatIds=new Set(beats.map(row=>row.id));
  const shots=head.shots.filter(row=>sceneIds.has(row.scene_id)&&row.rendition_id===rendition.id).map(({id,version,scene_id,rendition_id,order_key,beat_refs,duration})=>({id,version,scene_id,rendition_id,order_key,beat_refs,duration}));
  const lines=head.lines.filter(row=>beatIds.has(row.beat_id)),speakerIds=new Set(lines.map(row=>row.speaker_id)),speakers=head.characters.filter(row=>speakerIds.has(row.id)).map(({id,version,name})=>({id,version,name}));
  const tracks=head.audio_tracks.filter(row=>row.rendition_id===rendition.id),cues=head.audio_cues.filter(row=>row.episode_id===episode.id&&row.rendition_id===rendition.id),refIds=new Set(cues.flatMap(row=>row.asset_ref_ids)),references=head.asset_references.filter(row=>refIds.has(row.id)),assetIds=new Set(references.map(row=>row.asset_id));
  const assets=head.assets.filter(row=>assetIds.has(row.id)).map(asset=>{if(asset.status!=='ready')return asset;const {path:_path,...file}=asset.file;return {...asset,file};});
  if(scenes.length>2000||beats.length>8192||shots.length>5000||lines.length>16384||speakers.length>4096||tracks.length>256||cues.length>2048||references.length>8192||assets.length>8192)throw new ProjectApplicationError('INPUT_LIMIT','complete episode sound membership; no truncated source returned');
  const body={contractVersion:1,ownerScope,target,query,source,episode,rendition,scenes,beats,shots,lines,speakers,tracks,cues,references,assets,coverage:'complete_selected_episode_video_sound_declarations',mediaProof:'not_loaded'};
  const value=captureProjectCommand(EpisodeSoundSourceSchema,{...body,digest:projectCommandDigest(body,EPISODE_SOUND_SOURCE_BYTES,'episode sound source digest')},'complete episode sound source',EPISODE_SOUND_SOURCE_BYTES-8192);
  if(!episodeSoundMatches(value))throw new ProjectApplicationError('STORAGE_FAILED','episode sound complete source relationships');return value;
}
