import {SoundContinuationQuerySchema,SoundContinuationSourceSchema,SOUND_CONTINUATION_QUERY_BYTES,SOUND_CONTINUATION_SOURCE_BYTES,SOUND_CONTINUATION_MAX_CUES,soundContinuationMatches} from '@camery/ir/episode-sound-continuation';
import type {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema} from '@camery/ir/workbench-author-types';
import type {StoredVersionState} from '@camery/versioning/node';
import type {z} from 'zod';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {episodeSoundHead} from './episode-sound.js';

/** Follow exact current-head cue bodies; exceed the bound by refusing the whole result, never by inventing a chain root. */
export function collectSoundContinuation(stored:StoredVersionState,ownerScope:z.infer<typeof WorkbenchDraftOwnerSchema>,target:z.infer<typeof WorkbenchDraftTargetSchema>,input:unknown){
  const query=captureProjectCommand(SoundContinuationQuerySchema,input,'sound continuation query',SOUND_CONTINUATION_QUERY_BYTES),{head,episode,rendition,source}=episodeSoundHead(stored,target,query);
  const cueMap=new Map(head.audio_cues.map(cue=>[cue.id,cue])),first=cueMap.get(query.cue.id);
  if(!first)throw new ProjectApplicationError('NOT_FOUND','sound continuation selected cue');
  if(first.version!==query.cue.version||first.episode_id!==episode.id||first.rendition_id!==rendition.id)throw new ProjectApplicationError('CONFLICT','sound continuation exact cue and episode');
  const cues:typeof head.audio_cues=[],seen=new Set<string>();let next:typeof first|undefined=first;
  while(next&&!seen.has(next.id)){if(cues.length>=SOUND_CONTINUATION_MAX_CUES)throw new ProjectApplicationError('INPUT_LIMIT','complete sound predecessor chain exceeds 128 cue bodies');cues.push(next);seen.add(next.id);next='continues_from' in next&&next.continues_from!==null?cueMap.get(next.continues_from):undefined;}
  const episodeMap=new Map(head.episodes.map(row=>[row.id,row])),trackMap=new Map(head.audio_tracks.map(row=>[row.id,row])),refMap=new Map(head.asset_references.map(row=>[row.id,row])),assetMap=new Map(head.assets.map(row=>[row.id,row]));
  const episodes=[...new Set(cues.map(c=>c.episode_id))].map(id=>({id,value:episodeMap.get(id)??null})),tracks=[...new Set(cues.map(c=>c.track_id))].map(id=>({id,value:trackMap.get(id)??null}));
  const referenceIds=new Set(cues.flatMap(c=>c.asset_ref_ids));if(referenceIds.size>8192)throw new ProjectApplicationError('INPUT_LIMIT','complete sound ancestry references');
  const references=[...referenceIds].map(id=>({id,value:refMap.get(id)??null})),assetIds=new Set(references.flatMap(row=>row.value?[row.value.asset_id]:[]));if(assetIds.size>8192)throw new ProjectApplicationError('INPUT_LIMIT','complete sound ancestry assets');
  const assets=[...assetIds].map(id=>{const asset=assetMap.get(id);if(!asset)return {id,value:null};if(asset.status!=='ready')return {id,value:asset};const {path:_path,...file}=asset.file;return {id,value:{...asset,file}};});
  const body={contractVersion:1,ownerScope,target,query,source,episode,rendition,cues,episodes,tracks,references,assets,coverage:'complete_selected_cue_ancestry_until_root_missing_or_cycle',mediaProof:'not_loaded'},value=captureProjectCommand(SoundContinuationSourceSchema,{...body,digest:projectCommandDigest(body,SOUND_CONTINUATION_SOURCE_BYTES,'sound continuation source digest')},'complete sound continuation source',SOUND_CONTINUATION_SOURCE_BYTES-8192);
  if(!soundContinuationMatches(value))throw new ProjectApplicationError('STORAGE_FAILED','sound continuation complete predecessor membership');return value;
}
