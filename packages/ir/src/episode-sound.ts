import {z} from 'zod';
import {StableId,RevisionRef,DialogueLine,AudioCue,AssetReference} from './legacy/v05-schema.js';
import {StoryboardPackageV09,NativeShotSchema} from './anchor-native-schema.js';
import {StoryboardPublicAssetSchema} from './storyboard-workbench.js';
import {RhythmQuerySchema} from './rhythm-strip.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {ShotAssemblyTimeSchema} from './shot-assembly.js';
import {resolveTimeline,type Rational} from '@camery/timeline';

export const EPISODE_SOUND_QUERY_BYTES=4096,EPISODE_SOUND_SOURCE_BYTES=8388608,EPISODE_SOUND_REPORT_BYTES=4194304;
export const EpisodeSoundQuerySchema=RhythmQuerySchema.extend({expectedPackageDigest:WorkbenchDraftHashSchema});
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const AudioTrack=StoryboardPackageV09.shape.audio_tracks.element;
export const EpisodeSoundBodySchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,query:EpisodeSoundQuerySchema,
  source:z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:Revision,writeVersion:Revision,packageDigest:WorkbenchDraftHashSchema}),
  episode:StoryboardPackageV09.shape.episodes.element,rendition:StoryboardPackageV09.shape.renditions.element,
  scenes:z.array(StoryboardPackageV09.shape.scenes.element.pick({id:true,version:true,episode_id:true,order_key:true,title:true})).max(2000),
  beats:z.array(StoryboardPackageV09.shape.beats.element.pick({id:true,version:true,scene_id:true,order_key:true,kind:true})).max(8192),
  shots:z.array(NativeShotSchema.pick({id:true,version:true,scene_id:true,rendition_id:true,order_key:true,beat_refs:true,duration:true})).max(5000),
  lines:z.array(DialogueLine).max(16384),speakers:z.array(StoryboardPackageV09.shape.characters.element.pick({id:true,version:true,name:true})).max(4096),
  tracks:z.array(AudioTrack).max(256),cues:z.array(AudioCue).max(2048),references:z.array(AssetReference).max(8192),assets:z.array(StoryboardPublicAssetSchema).max(8192),
  coverage:z.literal('complete_selected_episode_video_sound_declarations'),mediaProof:z.literal('not_loaded')});
export const EpisodeSoundSourceSchema=EpisodeSoundBodySchema.extend({digest:WorkbenchDraftHashSchema});
export type EpisodeSoundSource=z.infer<typeof EpisodeSoundSourceSchema>;
export type EpisodeSoundQuery=z.infer<typeof EpisodeSoundQuerySchema>;
const pin=(row:{id:string;version:number})=>({id:row.id,version:row.version});

/** Relationship checks do not turn a declaration or its digest into permission or byte evidence. */
export function episodeSoundMatches(s:EpisodeSoundSource):boolean{
  const q=s.query,m=s.source;
  if(s.target.projectId!==m.projectId||q.expectedProjectId!==m.projectId||q.expectedSnapshotRevision!==m.snapshotRevision||q.expectedWriteVersion!==m.writeVersion||q.expectedPackageDigest!==m.packageDigest||s.episode.id!==q.episode.id||s.episode.version!==q.episode.version||s.rendition.id!==q.rendition.id||s.rendition.version!==q.rendition.version||s.rendition.kind!=='video')return false;
  const collections=[s.scenes,s.beats,s.shots,s.lines,s.speakers,s.tracks,s.cues,s.references,s.assets],ids=collections.flatMap(rows=>rows.map(row=>row.id));
  if(new Set([s.episode.id,s.rendition.id,...ids]).size!==ids.length+2)return false;
  const scenes=new Map(s.scenes.map(row=>[row.id,row])),beats=new Map(s.beats.map(row=>[row.id,row])),lines=new Map(s.lines.map(row=>[row.id,row])),speakers=new Set(s.speakers.map(row=>row.id)),tracks=new Map(s.tracks.map(row=>[row.id,row])),refs=new Map(s.references.map(row=>[row.id,row])),assets=new Set(s.assets.map(row=>row.id));
  if(s.scenes.some(row=>row.episode_id!==s.episode.id)||s.beats.some(row=>!scenes.has(row.scene_id))||s.shots.some(row=>!scenes.has(row.scene_id)||row.rendition_id!==s.rendition.id||row.beat_refs.some(id=>beats.get(id)?.scene_id!==row.scene_id))||s.lines.some(row=>!beats.has(row.beat_id)||!speakers.has(row.speaker_id))||s.tracks.some(row=>row.rendition_id!==s.rendition.id))return false;
  for(const c of s.cues){if(c.episode_id!==s.episode.id||c.rendition_id!==s.rendition.id||!tracks.has(c.track_id)||tracks.get(c.track_id)!.role!==c.kind||c.asset_ref_ids.some(id=>!refs.has(id)))return false;
    if('line_id' in c){const line=lines.get(c.line_id);if(!line||(line.kind==='narration')!==(c.kind==='narration')||line.only_rendition_ids!==null&&!line.only_rendition_ids.includes(s.rendition.id))return false;}
    else if(c.scene_id!==null&&!scenes.has(c.scene_id)||c.beat_refs.some(id=>!beats.has(id)||c.scene_id!==null&&beats.get(id)!.scene_id!==c.scene_id))return false;
  }
  const usedRefs=new Set(s.cues.flatMap(row=>row.asset_ref_ids)),usedAssets=new Set(s.references.map(row=>row.asset_id)),usedSpeakers=new Set(s.lines.map(row=>row.speaker_id));
  return usedRefs.size===refs.size&&s.references.every(row=>usedRefs.has(row.id)&&assets.has(row.asset_id))&&usedAssets.size===assets.size&&usedSpeakers.size===speakers.size;
}
const Interval=z.strictObject({start:ShotAssemblyTimeSchema,end:ShotAssemblyTimeSchema,duration:ShotAssemblyTimeSchema});
export const EpisodeSoundReportSchema=z.strictObject({contractVersion:z.literal(1),ruleVersion:z.literal('episode-sound-declarations-v1'),sourceDigest:WorkbenchDraftHashSchema,episode:RevisionRef,rendition:RevisionRef,timing:RhythmQuerySchema.shape.timing,total:ShotAssemblyTimeSchema.nullable(),
  cues:z.array(z.strictObject({cue:RevisionRef,kind:AudioTrack.shape.role,track:RevisionRef,interval:Interval.nullable(),intervalState:z.enum(['resolved','unresolved','has_issues']),line:RevisionRef.nullable(),continuation:z.enum(['none','outside_scope_reference_not_read','invalid_in_scope_reference']),actualReadyAudioReferences:z.int().nonnegative(),plannedReferences:z.int().nonnegative(),unavailableAudioReferences:z.int().nonnegative()})).max(2048),
  subtitles:z.array(z.strictObject({line:RevisionRef,kind:DialogueLine.shape.kind,eligible:z.boolean(),cues:z.array(RevisionRef).max(2048),timing:z.enum(['excluded_rendition','untimed','unresolved','cue_interval_issues','cue_intervals_only'])})).max(16384),
  issues:z.array(z.strictObject({code:z.string().min(1).max(128),where:z.string().max(2048),message:z.string().max(4096)})).max(32768),
  mediaProof:z.literal('not_loaded'),subtitleAlignment:z.literal('cue_intervals_only_no_word_alignment'),continuity:z.literal('declarations_only_no_audio_continuity_proof')});
export type EpisodeSoundReport=z.infer<typeof EpisodeSoundReportSchema>;
export const EpisodeSoundReportSubmissionCommandSchema=z.strictObject({contractVersion:z.literal(1),operation:z.literal('episode_sound_report_submission'),requestKey:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),sourceDigest:WorkbenchDraftHashSchema,episode:RevisionRef,rendition:RevisionRef,action:z.enum(['submit_for_review','hold','request_recheck']),reason:z.string().min(1).max(2000),authorization:z.literal('not_evaluated'),dispatch:z.literal('not_requested'),meaning:z.literal('episode_sound_report_submission_command_declaration_only')});
export type EpisodeSoundReportSubmissionCommand=z.infer<typeof EpisodeSoundReportSubmissionCommandSchema>;
export const EpisodeSoundReportServiceReceiptSchema=z.strictObject({contractVersion:z.literal(1),operation:z.literal('episode_sound_report_submission'),requestKey:EpisodeSoundReportSubmissionCommandSchema.shape.requestKey,requestDigest:WorkbenchDraftHashSchema,sourceDigest:WorkbenchDraftHashSchema,episode:EpisodeSoundReportSubmissionCommandSchema.shape.episode,rendition:EpisodeSoundReportSubmissionCommandSchema.shape.rendition,state:z.enum(['accepted','rejected','unresolved']),authorization:z.enum(['not_evaluated','verified','rejected']),serverRevision:z.string().regex(/^(?:0|[1-9]\d*)$(?![\s\S])$/).nullable(),meaning:z.literal('episode_sound_report_service_receipt')});
export type EpisodeSoundReportServiceReceipt=z.infer<typeof EpisodeSoundReportServiceReceiptSchema>;
const wire=(value:Rational)=>({numerator:value.numerator.toString(),denominator:value.denominator.toString()});
/** Planned timing changes only the resolver adapter; the complete original duration declarations remain untouched. */
export function prepareEpisodeSound(input:EpisodeSoundSource):EpisodeSoundReport{
  const s=EpisodeSoundSourceSchema.parse(input);if(!episodeSoundMatches(s))throw new Error('Episode sound source relationships do not match the complete selected scope');
  const planned=s.query.timing==='planned',duration=(value:{planned:number;measured:number|null})=>planned?{...value,measured:null}:value;
  const resolved=resolveTimeline({episodes:[s.episode],renditions:[s.rendition],scenes:s.scenes,beats:s.beats,lines:s.lines,shots:s.shots.map(row=>({...row,duration:duration(row.duration)})),audio_tracks:s.tracks,audio_cues:s.cues.map(row=>({...row,extent:row.extent.kind==='fixed'?{...row.extent,duration:duration(row.extent.duration)}:row.extent}))});
  // A known local object cannot be a cue in an earlier episode. Outside-scope identity remains unverified.
  const knownIds=new Set([s.episode.id,s.rendition.id,...[s.scenes,s.beats,s.shots,s.lines,s.speakers,s.tracks,s.cues,s.references,s.assets].flatMap(rows=>rows.map(row=>row.id))]);
  const issues=[...resolved.issues];for(const [index,cue] of s.cues.entries())if('continues_from' in cue&&cue.continues_from!==null&&knownIds.has(cue.continues_from))issues.push({code:'CONTINUATION',where:'/audio_cues/'+index+'/continues_from',message:'Continuation targets an object in the selected scope; it cannot prove a same-kind cue in an earlier episode.'});
  const timeline=resolved.timelines[0],tracks=new Map(s.tracks.map(row=>[row.id,row])),lines=new Map(s.lines.map(row=>[row.id,row])),refs=new Map(s.references.map(row=>[row.id,row])),assets=new Map(s.assets.map(row=>[row.id,row])),byLine=new Map<string,typeof s.cues>();
  const cues=s.cues.map((c,index)=>{if('line_id' in c){const group=byLine.get(c.line_id)??[];group.push(c);byLine.set(c.line_id,group);}const span=timeline?.spans.get(c.id),path='/audio_cues/'+index;let actualReadyAudioReferences=0,plannedReferences=0,unavailableAudioReferences=0;
    for(const id of c.asset_ref_ids){const ref=refs.get(id)!,asset=assets.get(ref.asset_id)!;if(ref.mode==='planned')plannedReferences++;else if(asset.status==='ready'&&asset.media_type==='audio')actualReadyAudioReferences++;else unavailableAudioReferences++;}
    return {cue:pin(c),kind:c.kind,track:pin(tracks.get(c.track_id)!),interval:span?{start:wire(span.start),end:wire(span.end),duration:wire(span.duration)}:null,intervalState:!span?'unresolved' as const:issues.some(issue=>issue.where===path||issue.where.startsWith(path+'/'))?'has_issues' as const:'resolved' as const,line:'line_id' in c?pin(lines.get(c.line_id)!):null,continuation:'continues_from' in c&&c.continues_from!==null?knownIds.has(c.continues_from)?'invalid_in_scope_reference' as const:'outside_scope_reference_not_read' as const:'none' as const,actualReadyAudioReferences,plannedReferences,unavailableAudioReferences};});
  const cueMap=new Map(cues.map(row=>[row.cue.id,row]));
  const subtitles=s.lines.map(line=>{const eligible=line.only_rendition_ids===null||line.only_rendition_ids.includes(s.rendition.id),bound=byLine.get(line.id)??[];return {line:pin(line),kind:line.kind,eligible,cues:bound.map(pin),timing:!eligible?'excluded_rendition' as const:!bound.length?'untimed' as const:bound.some(c=>!cueMap.get(c.id)?.interval)?'unresolved' as const:bound.some(c=>cueMap.get(c.id)?.intervalState==='has_issues')?'cue_interval_issues' as const:'cue_intervals_only' as const};});
  return EpisodeSoundReportSchema.parse({contractVersion:1,ruleVersion:'episode-sound-declarations-v1',sourceDigest:s.digest,episode:pin(s.episode),rendition:pin(s.rendition),timing:s.query.timing,total:timeline?wire(timeline.duration):null,cues,subtitles,issues,mediaProof:'not_loaded',subtitleAlignment:'cue_intervals_only_no_word_alignment',continuity:'declarations_only_no_audio_continuity_proof'});
}
