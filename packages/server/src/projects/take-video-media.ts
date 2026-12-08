import {createHash} from 'node:crypto';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {TakeVideoCommandSchema,TakeVideoReceiptSchema,TAKE_VIDEO_COMMAND_BYTES,TAKE_VIDEO_RECEIPT_BYTES,TAKE_VIDEO_MEDIA_BYTES,takeVideoReceiptMatches,takeVideoAssetSummary} from '@camery/ir/take-video-media';
import {isPlannedShotTake,shotTakeSourceIssues} from '@camery/ir/shot-take';
import type {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema} from '@camery/ir/workbench-author-types';
import type {StoredVersionState} from '@camery/versioning/node';
import type {LocalCastingReferenceFiles} from '../anchors/casting-reference-files.js';
import type {z} from 'zod';
import {resolveNativeMediaSources,nativeMediaPinKey as key} from './native-media-sources.js';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {jsonEqual} from '@camery/ir/storyboard-native-match';

/** Exact retained asset reads for a current adopted take. The receipt observes bytes only, never an invented video probe. */
export class TakeVideoMediaReader{
  private readonly readFile:LocalCastingReferenceFiles['readPinned'];
  constructor(files:Pick<LocalCastingReferenceFiles,'readPinned'>){this.readFile=files.readPinned.bind(files);}
  async read(input:{ownerScope:z.infer<typeof WorkbenchDraftOwnerSchema>;target:z.infer<typeof WorkbenchDraftTargetSchema>;stored:StoredVersionState;command:unknown}){
    const command=captureProjectCommand(TakeVideoCommandSchema,input.command,'exact take original video command',TAKE_VIDEO_COMMAND_BYTES),head=captureProjectCommand(StoryboardPackageV09,input.stored.state.head,'take complete adopted package',67108864);
    if(head.revision.status!=='adopted'||head.project.id!==input.target.projectId||head.project.id!==command.expectedProjectId||head.revision.number!==command.expectedSnapshotRevision||input.stored.writeVersion!==command.expectedWriteVersion||projectCommandDigest(head,67108864,'take video complete head')!==command.expectedPackageDigest)throw new ProjectApplicationError('CONFLICT','take original package and dual versions');
    const episode=head.episodes.find(row=>row.id===command.episode.id),rendition=head.renditions.find(row=>row.id===command.rendition.id),shot=head.shots.find(row=>row.id===command.shot.id),scene=shot?head.scenes.find(row=>row.id===shot.scene_id):null,take=head.shot_takes.find(row=>row.id===command.take.id);
    if(!episode||episode.version!==command.episode.version||!rendition||rendition.version!==command.rendition.version||rendition.kind!=='video'||!shot||shot.version!==command.shot.version||shot.rendition_id!==rendition.id||scene?.episode_id!==episode.id||!take||isPlannedShotTake(take)||take.status!=='adopted'||take.version!==command.take.version||take.shot_id!==shot.id||!jsonEqual(take.segment_revision_id,command.segment)||!jsonEqual(take.media_asset_id,command.asset))throw new ProjectApplicationError('CONFLICT','current adopted take, shot and exact source pins');
    const resolved=resolveNativeMediaSources(input.stored,head,new Set([key(command.segment)]),new Set([key(command.asset)])),segment=resolved.segments.get(key(command.segment))!,asset=resolved.assets.get(key(command.asset))!;
    if(asset.status!=='ready'||asset.media_type!=='video'||asset.file.sha256!==command.sha256||asset.file.mime_type!==command.mime||shotTakeSourceIssues(take,shot,segment,asset).length)throw new ProjectApplicationError('CONFLICT','exact retained take media, provenance and usable interval');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);try{const bytes=await this.readFile({tenantId:input.ownerScope.tenantId,projectKey:input.ownerScope.projectId,nativeTenantId:input.target.tenantId,nativeProjectId:input.target.projectId},asset,controller.signal);if(!(bytes instanceof Uint8Array)||bytes.byteLength===0||bytes.byteLength>TAKE_VIDEO_MEDIA_BYTES||createHash('sha256').update(bytes).digest('hex')!==command.sha256)throw new ProjectApplicationError('STORAGE_FAILED','complete original take video bytes');controller.signal.throwIfAborted();
      const {path:_path,...file}=asset.file,body={contractVersion:1,ownerScope:input.ownerScope,target:input.target,command,take,segment:command.segment,asset:takeVideoAssetSummary({...asset,file}),bytes:bytes.byteLength,sourceOrigin:head.assets.some(row=>key(row)===key(asset))?'snapshot':'retained',mediaProof:'complete_bytes_sha_observed_video_not_probed',meaning:'adopted_take_original_file_read_only'},receipt=captureProjectCommand(TakeVideoReceiptSchema,{...body,digest:projectCommandDigest(body,TAKE_VIDEO_RECEIPT_BYTES)},'take video original bytes observation',TAKE_VIDEO_RECEIPT_BYTES);if(!takeVideoReceiptMatches(receipt))throw new ProjectApplicationError('STORAGE_FAILED','take original video receipt binding');return {receipt,bytes};
    }catch(error){if(error instanceof ProjectApplicationError)throw error;throw new ProjectApplicationError('STORAGE_FAILED','original take video file unavailable');}finally{clearTimeout(timer);}
  }
}
