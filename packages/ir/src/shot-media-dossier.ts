import {z} from 'zod';
import {StableId,RevisionRef,AssetReference,Segment} from './legacy/v05-schema.js';
import {NativeShotSchema,StoryboardPackageV09} from './anchor-native-schema.js';
import {NativeShotTakeSchema,isPlannedShotTake,shotTakeSourceIssues} from './shot-take.js';
import {StoryboardPublicAssetSchema} from './storyboard-workbench.js';
import {WorkbenchExpectationSchema} from './workbench.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {AdoptedFrameMediaCommandSchema,AdoptedFrameMimeSchema} from './adopted-frame-media.js';
import {jsonEqual} from './storyboard-native-match.js';

export const SHOT_MEDIA_QUERY_BYTES=4096,SHOT_MEDIA_DOSSIER_BYTES=2097152;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Count=z.int().nonnegative().max(100000);
export const ShotMediaQuerySchema=WorkbenchExpectationSchema.extend({expectedProjectId:StableId,shotId:StableId});
const Origin=z.enum(['snapshot','retained','unresolved']);
const SegmentSource=z.strictObject({pin:RevisionRef,currentVersion:Revision.nullable(),origin:Origin,value:Segment.nullable()});
const AssetSource=z.strictObject({pin:RevisionRef,currentVersion:Revision.nullable(),origin:Origin,value:StoryboardPublicAssetSchema.nullable()});
export const ShotMediaDossierBodySchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,query:ShotMediaQuerySchema,
  source:z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:Revision,writeVersion:Revision,packageDigest:WorkbenchDraftHashSchema}),shot:NativeShotSchema,
  panels:z.array(z.strictObject({panel:StoryboardPackageV09.shape.panels.element,references:z.array(z.strictObject({reference:AssetReference,asset:StoryboardPublicAssetSchema})).max(512),image:AdoptedFrameMediaCommandSchema.nullable()})).max(128),
  shotReferences:z.array(z.strictObject({reference:AssetReference,asset:StoryboardPublicAssetSchema})).max(1024),
  takes:z.array(z.strictObject({take:NativeShotTakeSchema,segment:SegmentSource,asset:AssetSource.nullable(),issues:z.array(z.strictObject({code:z.string().min(1).max(128),field:z.string().min(1).max(128),message:z.string().min(1).max(2000)})).max(16),sharedUses:z.strictObject({total:Count,adopted:Count,candidate:Count,rejected:Count,distinctShots:Count})})).max(512),
  coverage:z.literal('current_shot_declarations_and_exact_take_sources'),mediaProof:z.literal('not_loaded'),generationProvenance:z.literal('not_inferred'),meaning:z.literal('adopted_shot_media_dossier_read_only')});
export const ShotMediaDossierSchema=ShotMediaDossierBodySchema.extend({digest:WorkbenchDraftHashSchema});
export type ShotMediaQuery=z.infer<typeof ShotMediaQuerySchema>;
export type ShotMediaDossier=z.infer<typeof ShotMediaDossierSchema>;
export const shotMediaTakeGroup=(take:ShotMediaDossier['takes'][number]['take'])=>JSON.stringify([take.segment_revision_id.id+'/'+take.segment_revision_id.version,take.media_asset_id?take.media_asset_id.id+'/'+take.media_asset_id.version:null]);
export function shotMediaTakeIssues(take:ShotMediaDossier['takes'][number]['take'],shot:ShotMediaDossier['shot'],segment:z.infer<typeof Segment>|null,asset:z.infer<typeof StoryboardPublicAssetSchema>|null){return segment?shotTakeSourceIssues(take,shot,segment,asset):[{code:'SOURCE_UNAVAILABLE',field:'segment_revision_id',message:'Exact pinned segment body is not retained; no current version was substituted.'}];}
const pin=(row:{id:string;version:number})=>({id:row.id,version:row.version});
/** A command is available only for an actual current adopted keyframe; it proves no file access or provider provenance. */
export function shotMediaImageCommand(source:ShotMediaDossier['source'],shot:ShotMediaDossier['shot'],entry:ShotMediaDossier['panels'][number]){
  const selected=entry.references.find(value=>value.reference.id===entry.panel.adopted_asset_ref_id),ref=selected?.reference,asset=selected?.asset;
  if(!ref||ref.mode!=='actual'||ref.purpose!=='keyframe'||!asset||asset.status!=='ready'||asset.media_type!=='image'||!AdoptedFrameMimeSchema.safeParse(asset.file.mime_type).success)return null;
  return AdoptedFrameMediaCommandSchema.parse({expectedProjectId:source.projectId,expectedSnapshotRevision:source.snapshotRevision,expectedWriteVersion:source.writeVersion,expectedPackageDigest:source.packageDigest,shot:pin(shot),panel:pin(entry.panel),assetReference:pin(ref),asset:pin(asset),sha256:asset.file.sha256,mime:asset.file.mime_type});
}
export function shotMediaDossierMatches(page:ShotMediaDossier):boolean{
  const {query:q,source:s,shot}=page,key=(row:{id:string;version:number})=>row.id+'/'+row.version,unique=(rows:readonly {id:string}[])=>new Set(rows.map(row=>row.id)).size===rows.length;
  if(q.expectedProjectId!==page.target.projectId||q.expectedProjectId!==s.projectId||q.expectedSnapshotRevision!==s.snapshotRevision||q.expectedWriteVersion!==s.writeVersion||q.shotId!==shot.id||!unique(page.panels.map(row=>row.panel))||!unique(page.takes.map(row=>row.take))||!unique(page.shotReferences.map(row=>row.reference)))return false;
  const refs=new Map<string,unknown>(),assets=new Map<string,unknown>(),currentAssets=new Map<string,ShotMediaDossier['shotReferences'][number]['asset']>();
  function reference(row:ShotMediaDossier['shotReferences'][number]){if(row.reference.asset_id!==row.asset.id)return false;const old=refs.get(row.reference.id),oldAsset=assets.get(key(row.asset)),current=currentAssets.get(row.asset.id);if(old&&!jsonEqual(old,row.reference)||oldAsset&&!jsonEqual(oldAsset,row.asset)||current&&!jsonEqual(current,row.asset))return false;refs.set(row.reference.id,row.reference);assets.set(key(row.asset),row.asset);currentAssets.set(row.asset.id,row.asset);return true;}
  if(page.shotReferences.length!==new Set(shot.asset_ref_ids).size||page.shotReferences.some(row=>!shot.asset_ref_ids.includes(row.reference.id)||!reference(row)))return false;
  for(const entry of page.panels){const ids=new Set([...entry.panel.candidate_asset_ref_ids,...(entry.panel.adopted_asset_ref_id?[entry.panel.adopted_asset_ref_id]:[])]);if(entry.panel.shot_id!==shot.id||!unique(entry.references.map(row=>row.reference))||entry.references.length!==ids.size||entry.references.some(row=>!ids.has(row.reference.id)||!reference(row))||!jsonEqual(entry.image,shotMediaImageCommand(s,shot,entry)))return false;}
  function resolved(row:ShotMediaDossier['takes'][number]['segment']|NonNullable<ShotMediaDossier['takes'][number]['asset']>){return row.origin==='unresolved'?row.value===null&&row.currentVersion!==row.pin.version:row.value!==null&&key(row.pin)===key(row.value)&&(row.origin==='snapshot'?row.currentVersion===row.pin.version:row.currentVersion!==row.pin.version)&&(row.currentVersion===null||row.currentVersion>=row.pin.version);}
  const segments=new Map<string,unknown>(),takeAssets=new Map<string,unknown>(),segmentVersions=new Map<string,number|null>(),assetVersions=new Map<string,number|null>(),groups=new Map<string,{shared:ShotMediaDossier['takes'][number]['sharedUses'];local:{total:number;adopted:number;candidate:number;rejected:number}}>();
  for(const row of page.takes){const t=row.take,u=row.sharedUses;
    if(t.shot_id!==shot.id||!jsonEqual(t.segment_revision_id,row.segment.pin)||!resolved(row.segment)||u.total<1||u.total!==u.adopted+u.candidate+u.rejected||u.distinctShots<1||u.distinctShots>u.total||u[t.status]<1)return false;
    if(isPlannedShotTake(t)?row.asset!==null:!row.asset||!jsonEqual(t.media_asset_id,row.asset.pin)||!resolved(row.asset))return false;
    const oldSegment=segments.get(key(row.segment.pin));if(oldSegment&&!jsonEqual(oldSegment,row.segment))return false;segments.set(key(row.segment.pin),row.segment);
    if(segmentVersions.has(row.segment.pin.id)&&segmentVersions.get(row.segment.pin.id)!==row.segment.currentVersion)return false;segmentVersions.set(row.segment.pin.id,row.segment.currentVersion);
    if(row.asset){const old=takeAssets.get(key(row.asset.pin)),current=assets.get(key(row.asset.pin)),declared=currentAssets.get(row.asset.pin.id);if(old&&!jsonEqual(old,row.asset)||current&&!jsonEqual(current,row.asset.value)||declared&&row.asset.currentVersion!==declared.version||assetVersions.has(row.asset.pin.id)&&assetVersions.get(row.asset.pin.id)!==row.asset.currentVersion)return false;takeAssets.set(key(row.asset.pin),row.asset);assetVersions.set(row.asset.pin.id,row.asset.currentVersion);}
    if(!jsonEqual(row.issues,shotMediaTakeIssues(t,shot,row.segment.value,row.asset?.value??null)))return false;
    const groupKey=shotMediaTakeGroup(t),group=groups.get(groupKey)??{shared:u,local:{total:0,adopted:0,candidate:0,rejected:0}};if(!jsonEqual(group.shared,u))return false;group.local.total++;group.local[t.status]++;groups.set(groupKey,group);
  }
  for(const {shared,local} of groups.values())if(shared.total<local.total||shared.adopted<local.adopted||shared.candidate<local.candidate||shared.rejected<local.rejected||shared.distinctShots>shared.total-local.total+1)return false;
  return true;
}
