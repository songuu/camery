import {z} from 'zod';
import {Asset,AssetReference,DialogueLine,RevisionRef,Segment} from './legacy/v05-schema.js';
import {StoryboardPackageV09,NativeAnchorBindingSchema} from './anchor-native-schema.js';
import {NativeShotTakeSchema,ShotTakeLineageSchema} from './shot-take.js';
import {RhythmQuerySchema,RhythmReportSchema,rhythmReportMatches,type RhythmQuery} from './rhythm-strip.js';

export const STORYBOARD_WORKBENCH_QUERY_BYTES=4096,STORYBOARD_WORKBENCH_BYTES=8388608;
export const StoryboardWorkbenchQuerySchema=RhythmQuerySchema;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
/** A declaration is not a file capability. Public metadata has no local path or playable URL. */
export const StoryboardPublicAssetSchema=z.discriminatedUnion('status',[
  Asset.options[0].extend({file:Asset.options[0].shape.file.omit({path:true})}),Asset.options[1]
]);
const CurrentVersion=Revision.nullable();
export const StoryboardWorkbenchBodySchema=z.strictObject({contractVersion:z.literal(1),rhythm:RhythmReportSchema,
  beats:z.array(StoryboardPackageV09.shape.beats.element).max(8192),lines:z.array(DialogueLine).max(16384),panels:z.array(StoryboardPackageV09.shape.panels.element).max(15000),takes:z.array(NativeShotTakeSchema).max(10000),
  segments:z.array(z.strictObject({value:Segment,currentVersion:CurrentVersion})).max(10000),assets:z.array(z.strictObject({value:StoryboardPublicAssetSchema,currentVersion:CurrentVersion})).max(20000),assetReferences:z.array(AssetReference).max(20000),
  anchorBindings:z.array(NativeAnchorBindingSchema).max(5000),locks:z.array(StoryboardPackageV09.shape.locks.element).max(65536),
  shotLineage:z.array(StoryboardPackageV09.shape.shot_lineage.element).max(65536),takeLineage:z.array(ShotTakeLineageSchema).max(65536),
  readSet:z.array(RevisionRef).max(65536),mediaAccess:z.literal('not_available'),generationState:z.literal('not_requested'),meaning:z.literal('one_adopted_storyboard_projection')});
export const StoryboardWorkbenchSchema=StoryboardWorkbenchBodySchema.extend({digest:Hash});
export type StoryboardWorkbench=z.infer<typeof StoryboardWorkbenchSchema>;
export type StoryboardWorkbenchBody=z.infer<typeof StoryboardWorkbenchBodySchema>;
export type StoryboardWorkbenchQuery=z.infer<typeof StoryboardWorkbenchQuerySchema>;
const key=(row:{id:string;version:number})=>row.id+'/'+row.version;

/** Linked histories remain full connected relations; no old body is invented for a retired identity. */
export function connectedStoryboardLineage<T extends {from_ids:string[];to_ids:string[]}>(rows:readonly T[],seeds:ReadonlySet<string>):T[]{
  const indexed=new Map<string,number[]>();for(const [index,row] of rows.entries())for(const id of [...row.from_ids,...row.to_ids]){const group=indexed.get(id)??[];group.push(index);indexed.set(id,group);}
  const queue=[...seeds],ids=new Set(queue),chosen=new Set<number>();for(let at=0;at<queue.length;at++)for(const index of indexed.get(queue[at]!)??[]){if(chosen.has(index))continue;chosen.add(index);const row=rows[index]!;for(const id of [...row.from_ids,...row.to_ids])if(!ids.has(id)){ids.add(id);queue.push(id);}}return rows.filter((_,index)=>chosen.has(index));
}

/** Public relationships only. Owned-history and complete membership are supplied by the host collector. */
export function storyboardWorkbenchMatches(query:RhythmQuery,value:StoryboardWorkbenchBody):boolean{
  if(!rhythmReportMatches(query,value.rhythm))return false;const s=value.rhythm.source,shots=new Map(s.shots.map(row=>[row.id,row])),scenes=new Set(s.scenes.map(row=>row.id)),beats=new Map(value.beats.map(row=>[row.id,row])),takes=new Set(value.takes.map(row=>row.id));
  const unique=(rows:readonly {id:string}[])=>new Set(rows.map(row=>row.id)).size===rows.length;
  if(!unique(value.beats)||!unique(value.lines)||!unique(value.panels)||!unique(value.takes)||!unique(value.assetReferences)||!unique(value.anchorBindings)||!unique(value.locks)||value.beats.some(row=>!scenes.has(row.scene_id))||value.lines.some(row=>!beats.has(row.beat_id))||s.shots.some(row=>row.beat_refs.some(id=>beats.get(id)?.scene_id!==row.scene_id))||value.panels.some(row=>!shots.has(row.shot_id))||value.takes.some(row=>!shots.has(row.shot_id)))return false;
  const segmentMap=new Map(value.segments.map(row=>[key(row.value),row])),assetMap=new Map(value.assets.map(row=>[key(row.value),row])),refs=new Map(value.assetReferences.map(row=>[row.id,row]));if(segmentMap.size!==value.segments.length||assetMap.size!==value.assets.length||value.segments.some(row=>row.value.rendition_id!==s.rendition.id||row.currentVersion!==null&&row.currentVersion<row.value.version)||value.assets.some(row=>row.currentVersion!==null&&row.currentVersion<row.value.version))return false;
  const segmentPins=new Set<string>(),assetPins=new Set<string>(),referenceIds=new Set<string>();
  for(const shot of s.shots)for(const id of shot.asset_ref_ids)referenceIds.add(id);
  for(const panel of value.panels){for(const id of panel.candidate_asset_ref_ids)referenceIds.add(id);if(panel.adopted_asset_ref_id)referenceIds.add(panel.adopted_asset_ref_id);}
  for(const take of value.takes){const segment=segmentMap.get(key(take.segment_revision_id));if(!segment)return false;segmentPins.add(key(segment.value));if(take.media_asset_id){const asset=assetMap.get(key(take.media_asset_id));if(!asset||asset.value.media_type!=='video')return false;assetPins.add(key(asset.value));}}
  if(segmentPins.size!==segmentMap.size||referenceIds.size!==refs.size||[...referenceIds].some(id=>!refs.has(id)))return false;
  // Only-ID AssetReference links resolve against the current snapshot, never as proof of historical selection bytes.
  const snapshotAssets=new Map(value.assets.filter(row=>row.currentVersion===row.value.version).map(row=>[row.value.id,row]));
  for(const ref of refs.values()){const asset=snapshotAssets.get(ref.asset_id);if(!asset)return false;assetPins.add(key(asset.value));}
  if(assetPins.size!==assetMap.size||[...assetMap.keys()].some(pin=>!assetPins.has(pin)))return false;
  if(value.anchorBindings.some(row=>{const target=row.target,actual=target.kind==='shot'?shots.get(target.id):value.panels.find(panel=>panel.id===target.id);return !actual||target.version>actual.version;}))return false;
  const consumed=[...s.readSet,...value.beats,...value.lines,...value.panels,...value.takes,...value.segments.map(row=>row.value),...value.assets.map(row=>row.value),...value.assetReferences,...value.anchorBindings],readSet=new Set(consumed.map(key));
  const consumedIds=new Set(consumed.map(row=>row.id));if(value.locks.some(row=>!consumedIds.has(row.target)))return false;for(const lock of value.locks)readSet.add(key(lock));
  if(value.readSet.length!==readSet.size||new Set(value.readSet.map(key)).size!==readSet.size||value.readSet.some(row=>!readSet.has(key(row))))return false;
  // Connected metadata may include retired IDs; every included component must connect back to this projection.
  for(const [rows,seeds] of [[value.shotLineage,new Set(shots.keys())],[value.takeLineage,takes]] as const)if(connectedStoryboardLineage(rows,seeds).length!==rows.length||rows.some(row=>row.revision>s.snapshotRevision))return false;
  return true;
}
