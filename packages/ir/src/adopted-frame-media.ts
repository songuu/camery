import {z} from 'zod';
import {RevisionRef,StableId} from './legacy/v05-schema.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftHashSchema as Hash} from './workbench-author-types.js';
import {StoryboardPackageV09} from './anchor-native-schema.js';

export const ADOPTED_FRAME_MEDIA_BYTES=67108864,ADOPTED_FRAME_COMMAND_BYTES=4096,ADOPTED_FRAME_RECEIPT_BYTES=4096,ADOPTED_FRAME_HEADER_BYTES=8192;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export const AdoptedFrameMimeSchema=z.enum(['image/png','image/jpeg','image/webp']);
/** An exact adopted panel binding, never a supplied path, provider address or private generation candidate. */
export const AdoptedFrameMediaCommandSchema=z.strictObject({expectedProjectId:StableId,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,expectedPackageDigest:Hash,shot:RevisionRef,panel:RevisionRef,assetReference:RevisionRef,asset:RevisionRef,sha256:Hash,mime:AdoptedFrameMimeSchema});
export type AdoptedFrameMediaCommand=z.infer<typeof AdoptedFrameMediaCommandSchema>;
export const AdoptedFrameMediaReceiptBodySchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,command:AdoptedFrameMediaCommandSchema,bytes:z.int().positive().max(ADOPTED_FRAME_MEDIA_BYTES),image:z.strictObject({width:Revision,height:Revision,mime:AdoptedFrameMimeSchema}),meaning:z.literal('adopted_panel_file_observed')});
export const AdoptedFrameMediaReceiptSchema=AdoptedFrameMediaReceiptBodySchema.extend({digest:Hash});
export type AdoptedFrameMediaReceipt=z.infer<typeof AdoptedFrameMediaReceiptSchema>;
/** Portable source evidence only. Importing this file grants no read/write capability and creates no clip or model request. */
export const AdoptedFrameHandoffSchema=z.strictObject({schema:z.literal('camery.adopted-frame-handoff/local-v1'),receipt:AdoptedFrameMediaReceiptSchema});
export type AdoptedFrameHandoff=z.infer<typeof AdoptedFrameHandoffSchema>;
export class AdoptedFrameBindingError extends Error{override readonly name='AdoptedFrameBindingError';constructor(readonly context:string){super('CONFLICT: adopted frame '+context);}}
/** Current native source facts only. The host separately confirms full package SHA, dual versions and actual bytes. */
export function resolveAdoptedFrameBinding(headInput:unknown,commandInput:AdoptedFrameMediaCommand){
  const head=StoryboardPackageV09.parse(headInput),command=AdoptedFrameMediaCommandSchema.parse(commandInput),shot=head.shots.find(row=>row.id===command.shot.id),panel=head.panels.find(row=>row.id===command.panel.id),reference=head.asset_references.find(row=>row.id===command.assetReference.id),asset=head.assets.find(row=>row.id===command.asset.id);
  if(head.revision.status!=='adopted'||head.project.id!==command.expectedProjectId||head.revision.number!==command.expectedSnapshotRevision||!shot||shot.version!==command.shot.version||!panel||panel.version!==command.panel.version||panel.shot_id!==shot.id||panel.adopted_asset_ref_id!==command.assetReference.id||!reference||reference.version!==command.assetReference.version||reference.mode!=='actual'||reference.purpose!=='keyframe'||reference.asset_id!==command.asset.id||!asset||asset.version!==command.asset.version||asset.status!=='ready'||asset.media_type!=='image'||asset.file.sha256!==command.sha256||asset.file.mime_type!==command.mime)throw new AdoptedFrameBindingError('actual adopted panel, reference and ready image');return {head,shot,panel,reference,asset};
}
