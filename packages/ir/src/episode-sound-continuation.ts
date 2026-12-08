import {z} from 'zod';
import {StableId,RevisionRef,AudioCue,AssetReference} from './legacy/v05-schema.js';
import {StoryboardPackageV09} from './anchor-native-schema.js';
import {StoryboardPublicAssetSchema} from './storyboard-workbench.js';
import {EpisodeSoundBodySchema,EpisodeSoundQuerySchema,type EpisodeSoundSource} from './episode-sound.js';
import {WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {jsonEqual} from './storyboard-native-match.js';
import {compareKeys} from '@camery/timeline';

export const SOUND_CONTINUATION_QUERY_BYTES=4096,SOUND_CONTINUATION_SOURCE_BYTES=4194304,SOUND_CONTINUATION_REPORT_BYTES=2097152,SOUND_CONTINUATION_MAX_CUES=128;
export const SoundContinuationQuerySchema=EpisodeSoundQuerySchema.extend({cue:RevisionRef});
const Episode=StoryboardPackageV09.shape.episodes.element,Track=StoryboardPackageV09.shape.audio_tracks.element;
export const SoundContinuationBodySchema=EpisodeSoundBodySchema.pick({contractVersion:true,ownerScope:true,target:true,source:true,episode:true,rendition:true}).extend({query:SoundContinuationQuerySchema,
  cues:z.array(AudioCue).min(1).max(SOUND_CONTINUATION_MAX_CUES),
  episodes:z.array(z.strictObject({id:StableId,value:Episode.nullable()})).min(1).max(SOUND_CONTINUATION_MAX_CUES),
  tracks:z.array(z.strictObject({id:StableId,value:Track.nullable()})).min(1).max(SOUND_CONTINUATION_MAX_CUES),
  references:z.array(z.strictObject({id:StableId,value:AssetReference.nullable()})).max(8192),
  assets:z.array(z.strictObject({id:StableId,value:StoryboardPublicAssetSchema.nullable()})).max(8192),
  coverage:z.literal('complete_selected_cue_ancestry_until_root_missing_or_cycle'),mediaProof:z.literal('not_loaded')});
export const SoundContinuationSourceSchema=SoundContinuationBodySchema.extend({digest:WorkbenchDraftHashSchema});
export type SoundContinuationSource=z.infer<typeof SoundContinuationSourceSchema>;
export type SoundContinuationQuery=z.infer<typeof SoundContinuationQuerySchema>;
const pin=(value:{id:string;version:number})=>({id:value.id,version:value.version});
const previousId=(cue:z.infer<typeof AudioCue>)=>'continues_from' in cue?cue.continues_from:null;

/** Membership is complete and ordered along the one predecessor pointer; missing bodies stay explicit. */
export function soundContinuationMatches(s:SoundContinuationSource):boolean{
  const q=s.query,m=s.source,first=s.cues[0];
  if(!first||s.target.projectId!==m.projectId||q.expectedProjectId!==m.projectId||q.expectedSnapshotRevision!==m.snapshotRevision||q.expectedWriteVersion!==m.writeVersion||q.expectedPackageDigest!==m.packageDigest||!jsonEqual(pin(s.episode),q.episode)||!jsonEqual(pin(s.rendition),q.rendition)||s.rendition.kind!=='video'||!jsonEqual(pin(first),q.cue)||first.episode_id!==s.episode.id||first.rendition_id!==s.rendition.id)return false;
  const collections=[s.cues,s.episodes,s.tracks,s.references,s.assets],ids=collections.flatMap(rows=>rows.map(row=>row.id));if(new Set(ids).size!==ids.length||ids.includes(s.rendition.id))return false;
  const seen=new Set<string>();for(const [index,cue] of s.cues.entries()){seen.add(cue.id);const next=previousId(cue),after=s.cues[index+1];if(after&&(!next||seen.has(next)||after.id!==next))return false;}
  function complete<T extends {id:string}>(rows:readonly {id:string;value:T|null}[],wanted:Set<string>){return rows.length===wanted.size&&rows.every(row=>wanted.has(row.id)&&(row.value===null||row.id===row.value.id));}
  if(!complete(s.episodes,new Set(s.cues.map(row=>row.episode_id)))||!complete(s.tracks,new Set(s.cues.map(row=>row.track_id)))||!complete(s.references,new Set(s.cues.flatMap(row=>row.asset_ref_ids)))||!complete(s.assets,new Set(s.references.flatMap(row=>row.value?[row.value.asset_id]:[]))))return false;
  return jsonEqual(s.episodes.find(row=>row.id===s.episode.id)?.value,s.episode);
}
const Issue=z.enum(['missing_cue','cycle','wrong_kind','wrong_rendition','episode_unavailable','not_earlier_episode','track_unavailable','track_kind_mismatch','track_rendition_mismatch']);
export const SoundContinuationReportSchema=z.strictObject({contractVersion:z.literal(1),ruleVersion:z.literal('sound-continuation-declarations-v1'),sourceDigest:WorkbenchDraftHashSchema,cue:RevisionRef,
  stop:z.strictObject({kind:z.enum(['root','missing_cue','cycle']),requested:StableId.nullable()}),
  nodes:z.array(z.strictObject({cue:RevisionRef,episode:RevisionRef.nullable(),track:RevisionRef.nullable(),issues:z.array(Issue).max(10),actualReadyAudioReferences:z.int().nonnegative(),plannedReferences:z.int().nonnegative(),unavailableAudioReferences:z.int().nonnegative(),missingReferences:z.int().nonnegative()})).min(1).max(SOUND_CONTINUATION_MAX_CUES),
  edges:z.array(z.strictObject({from:RevisionRef,requested:StableId,previous:RevisionRef.nullable(),issues:z.array(Issue).max(10),assetComparison:z.enum(['same_actual_audio_declarations','different_actual_audio_declarations','incomplete_audio_declarations']),sharedActualAudioAssets:z.array(RevisionRef).max(8192),mixChanged:z.boolean().nullable()})).max(SOUND_CONTINUATION_MAX_CUES),
  mediaProof:z.literal('not_loaded'),timeCoverage:z.literal('per_episode_anchors_not_resolved_here'),continuity:z.literal('declarations_only_no_audio_continuity_proof')});
export type SoundContinuationReport=z.infer<typeof SoundContinuationReportSchema>;
export function prepareSoundContinuation(input:SoundContinuationSource):SoundContinuationReport{
  const s=SoundContinuationSourceSchema.parse(input);if(!soundContinuationMatches(s))throw new Error('Sound continuation source does not match the ordered complete predecessor membership');
  const cues=new Map(s.cues.map(c=>[c.id,c])),episodes=new Map(s.episodes.map(row=>[row.id,row.value])),tracks=new Map(s.tracks.map(row=>[row.id,row.value])),refs=new Map(s.references.map(row=>[row.id,row.value])),assets=new Map(s.assets.map(row=>[row.id,row.value]));
  function audio(cue:z.infer<typeof AudioCue>){let actualReadyAudioReferences=0,plannedReferences=0,unavailableAudioReferences=0,missingReferences=0;const actualAssets=new Map<string,z.infer<typeof RevisionRef>>();
    for(const id of cue.asset_ref_ids){const ref=refs.get(id);if(!ref){missingReferences++;continue;}if(ref.mode==='planned'){plannedReferences++;continue;}const asset=assets.get(ref.asset_id);if(!asset||asset.status!=='ready'||asset.media_type!=='audio'){unavailableAudioReferences++;continue;}actualReadyAudioReferences++;actualAssets.set(asset.id,pin(asset));}
    return {counts:{actualReadyAudioReferences,plannedReferences,unavailableAudioReferences,missingReferences},actualAssets,complete:cue.asset_ref_ids.length>0&&actualReadyAudioReferences===cue.asset_ref_ids.length};
  }
  const audioByCue=new Map(s.cues.map(cue=>[cue.id,audio(cue)]));
  const nodes:SoundContinuationReport['nodes']=s.cues.map(cue=>{const episode=episodes.get(cue.episode_id),track=tracks.get(cue.track_id),issues:SoundContinuationReport['nodes'][number]['issues']=[];if(!episode)issues.push('episode_unavailable');if(!track)issues.push('track_unavailable');else{if(track.role!==cue.kind)issues.push('track_kind_mismatch');if(track.rendition_id!==cue.rendition_id)issues.push('track_rendition_mismatch');}return {cue:pin(cue),episode:episode?pin(episode):null,track:track?pin(track):null,issues,...audioByCue.get(cue.id)!.counts};});
  const seen=new Set<string>(),edges:SoundContinuationReport['edges']=[];let stop:SoundContinuationReport['stop']={kind:'root',requested:null};
  for(const c of s.cues){seen.add(c.id);const requested=previousId(c);if(requested===null)break;const previous=cues.get(requested),issues:SoundContinuationReport['edges'][number]['issues']=[];
    if(!previous){issues.push('missing_cue');stop={kind:'missing_cue',requested};}else{if(seen.has(previous.id)){issues.push('cycle');stop={kind:'cycle',requested};}if(previous.kind!==c.kind)issues.push('wrong_kind');if(previous.rendition_id!==c.rendition_id)issues.push('wrong_rendition');const a=episodes.get(c.episode_id),b=episodes.get(previous.episode_id);if(!a||!b)issues.push('episode_unavailable');else if(a.id===b.id||compareKeys(b.order_key,a.order_key)>=0)issues.push('not_earlier_episode');}
    const a=audioByCue.get(c.id)!,b=previous?audioByCue.get(previous.id):null,shared=b?[...a.actualAssets.values()].filter(asset=>b.actualAssets.has(asset.id)).toSorted((x,y)=>x.id<y.id?-1:x.id>y.id?1:0):[];
    edges.push({from:pin(c),requested,previous:previous?pin(previous):null,issues,assetComparison:!b||!a.complete||!b.complete?'incomplete_audio_declarations':a.actualAssets.size===b.actualAssets.size&&shared.length===a.actualAssets.size?'same_actual_audio_declarations':'different_actual_audio_declarations',sharedActualAudioAssets:shared,mixChanged:previous?!jsonEqual(c.mix,previous.mix):null});
    if(!previous||seen.has(previous.id))break;
  }
  return SoundContinuationReportSchema.parse({contractVersion:1,ruleVersion:'sound-continuation-declarations-v1',sourceDigest:s.digest,cue:pin(s.cues[0]!),stop,nodes,edges,mediaProof:'not_loaded',timeCoverage:'per_episode_anchors_not_resolved_here',continuity:'declarations_only_no_audio_continuity_proof'});
}

/** A frozen ancestry record may attach only to its exact originating sound declaration. */
export function soundContinuationMatchesEpisode(s:SoundContinuationSource,episode:EpisodeSoundSource):boolean{
  const {cue,...query}=s.query,current=episode.cues.find(row=>row.id===cue.id),root=s.cues[0];
  if(!jsonEqual(s.ownerScope,episode.ownerScope)||!jsonEqual(s.target,episode.target)||!jsonEqual(query,episode.query)||!jsonEqual(s.source,episode.source)||!jsonEqual(s.episode,episode.episode)||!jsonEqual(s.rendition,episode.rendition)||!current||!jsonEqual(root,current))return false;
  const track=s.tracks.find(row=>row.id===current.track_id)?.value;if(!jsonEqual(track,episode.tracks.find(row=>row.id===current.track_id)))return false;
  for(const id of current.asset_ref_ids){const ref=s.references.find(row=>row.id===id)?.value,other=episode.references.find(row=>row.id===id);if(!ref||!jsonEqual(ref,other)||!jsonEqual(s.assets.find(row=>row.id===ref.asset_id)?.value,episode.assets.find(row=>row.id===ref.asset_id)))return false;}
  // An ancestor can reuse a reference from another current-episode cue. Every known intersection must agree, including explicit missing bodies and collection identity.
  const known=new Map<string,{kind:string;value:unknown}>();
  function remember(kind:string,rows:readonly {id:string}[]){for(const value of rows)known.set(value.id,{kind,value});}
  remember('episode',[episode.episode]);remember('rendition',[episode.rendition]);remember('scene',episode.scenes);remember('beat',episode.beats);remember('shot',episode.shots);remember('line',episode.lines);remember('speaker',episode.speakers);remember('cue',episode.cues);remember('track',episode.tracks);remember('reference',episode.references);remember('asset',episode.assets);
  function agrees(kind:string,id:string,value:unknown){const old=known.get(id);return !old||old.kind===kind&&jsonEqual(old.value,value);}
  return s.cues.every(row=>agrees('cue',row.id,row))&&s.episodes.every(row=>agrees('episode',row.id,row.value))&&s.tracks.every(row=>agrees('track',row.id,row.value))&&s.references.every(row=>agrees('reference',row.id,row.value))&&s.assets.every(row=>agrees('asset',row.id,row.value));
}
