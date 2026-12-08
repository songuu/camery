import {z} from 'zod';
import {RevisionRef,ShotTake} from './legacy/v05-schema.js';
import {RhythmQuerySchema} from './rhythm-strip.js';
import {StoryboardPublicAssetSchema,type StoryboardWorkbench} from './storyboard-workbench.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {isPlannedShotTake,shotTakeSourceIssues} from './shot-take.js';
import {jsonEqual} from './storyboard-native-match.js';

export const TAKE_VIDEO_COMMAND_BYTES=4096,TAKE_VIDEO_RECEIPT_BYTES=8192,TAKE_VIDEO_HEADER_BYTES=16384,TAKE_VIDEO_MEDIA_BYTES=67108864;
export const TakeVideoMimeSchema=z.enum(['video/mp4','video/webm']);
export const TakeVideoCommandSchema=RhythmQuerySchema.extend({expectedPackageDigest:WorkbenchDraftHashSchema,shot:RevisionRef,take:RevisionRef,segment:RevisionRef,asset:RevisionRef,sha256:WorkbenchDraftHashSchema,mime:TakeVideoMimeSchema});
export type TakeVideoCommand=z.infer<typeof TakeVideoCommandSchema>;
export const TakeVideoAssetSummarySchema=z.strictObject({id:RevisionRef.shape.id,version:RevisionRef.shape.version,media_type:z.literal('video'),status:z.literal('ready'),file:z.strictObject({sha256:WorkbenchDraftHashSchema,mime_type:TakeVideoMimeSchema}),measured_seconds:z.number().positive(),generated_from_segment:RevisionRef});
export const TakeVideoReceiptBodySchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,command:TakeVideoCommandSchema,take:ShotTake,segment:RevisionRef,asset:TakeVideoAssetSummarySchema,bytes:z.int().positive().max(TAKE_VIDEO_MEDIA_BYTES),sourceOrigin:z.enum(['snapshot','retained']),mediaProof:z.literal('complete_bytes_sha_observed_video_not_probed'),meaning:z.literal('adopted_take_original_file_read_only')});
export const TakeVideoReceiptSchema=TakeVideoReceiptBodySchema.extend({digest:WorkbenchDraftHashSchema});
export type TakeVideoReceipt=z.infer<typeof TakeVideoReceiptSchema>;
const pin=(value:{id:string;version:number})=>({id:value.id,version:value.version});
/** Headers carry exact scalar identity, not unbounded descriptions; complete native bodies remain in the original projection. */
export function takeVideoAssetSummary(asset:z.infer<typeof StoryboardPublicAssetSchema>){if(asset.status!=='ready')return null;const parsed=TakeVideoAssetSummarySchema.safeParse({id:asset.id,version:asset.version,media_type:asset.media_type,status:asset.status,file:asset.file,measured_seconds:asset.measured_seconds,generated_from_segment:asset.generated_from_segment});return parsed.success?parsed.data:null;}
export function takeVideoCommand(p:StoryboardWorkbench,takeId:string):TakeVideoCommand|null{
  const t=p.takes.find(row=>row.id===takeId);if(!t||isPlannedShotTake(t)||t.status!=='adopted')return null;
  const shot=p.rhythm.source.shots.find(row=>row.id===t.shot_id),segment=p.segments.find(row=>jsonEqual(pin(row.value),t.segment_revision_id))?.value,asset=p.assets.find(row=>jsonEqual(pin(row.value),t.media_asset_id))?.value;
  if(!shot||!segment||!asset||asset.status!=='ready'||asset.media_type!=='video'||!TakeVideoMimeSchema.safeParse(asset.file.mime_type).success||shotTakeSourceIssues(t,shot,segment,asset).length)return null;
  return TakeVideoCommandSchema.parse({...p.rhythm.query,expectedPackageDigest:p.rhythm.source.packageDigest,shot:pin(shot),take:pin(t),segment:pin(segment),asset:pin(asset),sha256:asset.file.sha256,mime:asset.file.mime_type});
}
export function takeVideoReceiptMatches(receipt:TakeVideoReceipt):boolean{
  const c=receipt.command,t=receipt.take,a=receipt.asset,s=receipt.segment;
  return receipt.target.projectId===c.expectedProjectId&&jsonEqual(pin(t),c.take)&&t.status==='adopted'&&t.shot_id===c.shot.id&&jsonEqual(t.segment_revision_id,c.segment)&&jsonEqual(t.media_asset_id,c.asset)&&jsonEqual(s,c.segment)&&jsonEqual(pin(a),c.asset)&&a.file.sha256===c.sha256&&a.file.mime_type===c.mime&&jsonEqual(a.generated_from_segment,c.segment);
}
export function takeVideoMatchesProjection(receipt:TakeVideoReceipt,p:StoryboardWorkbench){const asset=p.assets.find(row=>jsonEqual(pin(row.value),receipt.command.asset))?.value;return !!asset&&takeVideoReceiptMatches(receipt)&&jsonEqual(receipt.command,takeVideoCommand(p,receipt.take.id))&&jsonEqual(receipt.take,p.takes.find(row=>row.id===receipt.take.id))&&jsonEqual(receipt.asset,takeVideoAssetSummary(asset));}
