import {z} from 'zod';
import {RevisionRef} from './legacy/v05-schema.js';
import {StoryboardPackageV09} from './anchor-native-schema.js';
import {EpisodeSoundQuerySchema,type EpisodeSoundSource} from './episode-sound.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {VoiceCastingAudioSummarySchema} from './voice-casting-media.js';

export const CUE_AUDIO_MEDIA_BYTES=67108864,CUE_AUDIO_COMMAND_BYTES=4096,CUE_AUDIO_RECEIPT_BYTES=8192,CUE_AUDIO_HEADER_BYTES=16384;
export const CueAudioCommandSchema=EpisodeSoundQuerySchema.extend({cue:RevisionRef,assetReference:RevisionRef,asset:RevisionRef,sha256:WorkbenchDraftHashSchema,mime:z.literal('audio/wav')});
export type CueAudioCommand=z.infer<typeof CueAudioCommandSchema>;
export const CueAudioReceiptBodySchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,command:CueAudioCommandSchema,audio:VoiceCastingAudioSummarySchema,meaning:z.literal('current_cue_audio_file_observed')});
export const CueAudioReceiptSchema=CueAudioReceiptBodySchema.extend({digest:WorkbenchDraftHashSchema});
export type CueAudioReceipt=z.infer<typeof CueAudioReceiptSchema>;
const pin=(row:{id:string;version:number})=>({id:row.id,version:row.version});
/** This projection offers only an exact current declaration. The server separately authorizes and reads the original bytes. */
export function cueAudioCommand(source:EpisodeSoundSource,cueId:string,referenceId:string):CueAudioCommand|null{
  const cue=source.cues.find(row=>row.id===cueId),ref=source.references.find(row=>row.id===referenceId),asset=ref?source.assets.find(row=>row.id===ref.asset_id):null;
  if(!cue||!cue.asset_ref_ids.includes(referenceId)||!ref||ref.mode!=='actual'||!asset||asset.status!=='ready'||asset.media_type!=='audio'||asset.file.mime_type!=='audio/wav')return null;
  return CueAudioCommandSchema.parse({...source.query,cue:pin(cue),assetReference:pin(ref),asset:pin(asset),sha256:asset.file.sha256,mime:'audio/wav'});
}
/** File paths originate only in the actual adopted head; no request or imported record can supply a path. */
export function resolveCueAudioBinding(input:unknown,command:CueAudioCommand){
  const head=StoryboardPackageV09.parse(input),cue=head.audio_cues.find(row=>row.id===command.cue.id),episode=head.episodes.find(row=>row.id===command.episode.id),rendition=head.renditions.find(row=>row.id===command.rendition.id),reference=head.asset_references.find(row=>row.id===command.assetReference.id),asset=head.assets.find(row=>row.id===command.asset.id);
  if(head.revision.status!=='adopted'||head.project.id!==command.expectedProjectId||head.revision.number!==command.expectedSnapshotRevision||!episode||episode.version!==command.episode.version||!rendition||rendition.version!==command.rendition.version||rendition.kind!=='video'||!cue||cue.version!==command.cue.version||cue.episode_id!==episode.id||cue.rendition_id!==rendition.id||!cue.asset_ref_ids.includes(command.assetReference.id)||!reference||reference.version!==command.assetReference.version||reference.mode!=='actual'||reference.asset_id!==command.asset.id||!asset||asset.version!==command.asset.version||asset.status!=='ready'||asset.media_type!=='audio'||asset.file.sha256!==command.sha256||asset.file.mime_type!==command.mime)throw new Error('Cue audio binding differs from the current adopted episode, cue, actual reference or ready WAV asset');
  return {head,cue,reference,asset};
}
