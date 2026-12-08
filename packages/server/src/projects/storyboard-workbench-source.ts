import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {StoryboardWorkbenchBodySchema,STORYBOARD_WORKBENCH_BYTES,connectedStoryboardLineage,storyboardWorkbenchMatches,type StoryboardWorkbenchQuery} from '@camery/ir/storyboard-workbench';
import type {RhythmReport} from '@camery/ir/rhythm-strip';
import type {StoredVersionState} from '@camery/versioning/node';
import {captureProjectCommand} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {resolveNativeMediaSources} from './native-media-sources.js';

/** Complete selected episode, with shared exact take sources and snapshot-only legacy reference declarations. */
export function collectStoryboardWorkbench(stored:StoredVersionState,query:StoryboardWorkbenchQuery,rhythm:RhythmReport){
  const head=StoryboardPackageV09.parse(stored.state.head),shotIds=new Set(rhythm.source.shots.map(row=>row.id)),sceneIds=new Set(rhythm.source.scenes.map(row=>row.id)),beats=head.beats.filter(row=>sceneIds.has(row.scene_id)),beatIds=new Set(beats.map(row=>row.id)),lines=head.lines.filter(row=>beatIds.has(row.beat_id)),panels=head.panels.filter(row=>shotIds.has(row.shot_id)),panelIds=new Set(panels.map(row=>row.id)),takes=head.shot_takes.filter(row=>shotIds.has(row.shot_id));
  const key=(row:{id:string;version:number})=>row.id+'/'+row.version,segmentPins=new Set(takes.map(row=>key(row.segment_revision_id))),assetPins=new Set(takes.flatMap(row=>row.media_asset_id?[key(row.media_asset_id)]:[]));
  const referenceIds=new Set([...rhythm.source.shots.flatMap(row=>row.asset_ref_ids),...panels.flatMap(row=>[...row.candidate_asset_ref_ids,...(row.adopted_asset_ref_id?[row.adopted_asset_ref_id]:[])])]),assetReferences=head.asset_references.filter(row=>referenceIds.has(row.id));
  if(assetReferences.length!==referenceIds.size)throw new ProjectApplicationError('STORAGE_FAILED','complete storyboard asset references');
  for(const ref of assetReferences){const asset=head.assets.find(row=>row.id===ref.asset_id);if(!asset)throw new ProjectApplicationError('STORAGE_FAILED','snapshot-only asset reference target');assetPins.add(key(asset));}
  const {segments:segmentMap,assets:assetMap}=resolveNativeMediaSources(stored,head,segmentPins,assetPins);
  const segments=[...segmentMap.values()].map(value=>({value,currentVersion:head.segments.find(row=>row.id===value.id)?.version??null})),assets=[...assetMap.values()].map(value=>{const currentVersion=head.assets.find(row=>row.id===value.id)?.version??null;if(value.status!=='ready')return {value,currentVersion};const {path:_,...file}=value.file;return {value:{...value,file},currentVersion};});
  const anchorBindings=head.anchor_bindings.filter(row=>row.target.kind==='shot'?shotIds.has(row.target.id):panelIds.has(row.target.id)),consumed=[...rhythm.source.readSet,...beats,...lines,...panels,...takes,...segmentMap.values(),...assetMap.values(),...assetReferences,...anchorBindings],ids=new Set(consumed.map(row=>row.id)),locks=head.locks.filter(row=>ids.has(row.target)),readSet=[...new Map([...consumed,...locks].map(({id,version})=>[id+'/'+version,{id,version}])).values()].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:a.version-b.version);
  const value=captureProjectCommand(StoryboardWorkbenchBodySchema,{contractVersion:1,rhythm,beats,lines,panels,takes,segments,assets,assetReferences,anchorBindings,locks,shotLineage:connectedStoryboardLineage(head.shot_lineage,shotIds),takeLineage:connectedStoryboardLineage(head.shot_take_lineage??[],new Set(takes.map(row=>row.id))),readSet,mediaAccess:'not_available',generationState:'not_requested',meaning:'one_adopted_storyboard_projection'},'complete storyboard workbench projection',STORYBOARD_WORKBENCH_BYTES);
  if(!storyboardWorkbenchMatches(query,value))throw new ProjectApplicationError('STORAGE_FAILED','storyboard projection source binding');return value;
}
