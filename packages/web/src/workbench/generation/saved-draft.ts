import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import type {WorkbenchDraft,WorkbenchDraftContextSchema} from '@camery/ir/workbench-draft';
import type {z} from 'zod';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError,type ApiClient} from '../../api.js';
import {captureDraftSaveCommand,captureSavedDraft,savedDraftOwner,type DraftReaderIdentity} from '../saved-draft.js';
import {captureFrameGenerationDraft,assertFrameGenerationSource,type FrameGenerationDraft} from './draft.js';

type Rendition=z.infer<typeof StoryboardPackageV09.shape.renditions.element>;
/** A video pin is read separately because the original frame context intentionally contains no presentation-version body. */
async function readVideo(client:ApiClient,projectId:string,local:FrameGenerationDraft,signal:AbortSignal){
  const head=local.head,history=await client.readWorkbenchObjectHistory(projectId,'renditions',local.context.shot.rendition_id,{expectedRevision:head.snapshotRevision,limit:1},signal);signal.throwIfAborted();
  const row=history.items[0];if(history.projectKey!==projectId||history.projectId!==head.projectId||history.snapshotRevision!==head.snapshotRevision||history.writeVersion!==head.writeVersion||history.items.length!==1||!row||row.deleted)throw new ApiError('DRAFT_SOURCE_STALE');
  const value=StoryboardPackageV09.shape.renditions.element.safeParse(row.value);if(!value.success||value.data.id!==local.context.shot.rendition_id||value.data.id!==row.ref.id||value.data.version!==row.ref.version||value.data.kind!=='video')throw new ApiError('BAD_RESPONSE');return value.data;
}
export function frameDraftContent(local:FrameGenerationDraft,rendition:Pick<Rendition,'id'|'version'|'kind'>,contextRef?:z.infer<typeof WorkbenchDraftContextSchema>){
  const c=local.context,s=c.source;if(rendition.id!==c.shot.rendition_id||rendition.kind!=='video')throw new ApiError('INVALID_REQUEST');
  const pins=new Map([...s.readSet,{id:rendition.id,version:rendition.version}].map(pin=>[pin.id+'/'+pin.version,pin]));
  const value=captureDraftSaveCommand({kind:'generation',contextRef:contextRef??{scope:{kind:'scene',id:c.shot.scene_id},episode:c.director.basedOn.episode,rendition:{id:rendition.id,version:rendition.version},focusObjectId:c.shot.id},base:{projectId:s.projectId,packageId:s.packageId,snapshotRevision:s.snapshotRevision,writeVersion:s.writeVersion,projectionDigest:c.digest,timing:'planned'},baseRevisions:[...pins.values()].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:a.version-b.version),body:{kind:'frame_generation',source:{shot:{id:c.shot.id,version:c.shot.version},style:c.styleRoot?{id:c.styleRoot.id,version:c.styleRoot.version}:null,props:c.propRoots.map(({id,version})=>({id,version}))},form:local.form},...(local.schema==='camery.frame-generation-draft/local-v2'?{supersedesDraftId:local.copySource.draftId,copySource:local.copySource}:{}),expectedDraftRevision:null});
  if(value.kind!=='generation')throw new ApiError('INVALID_REQUEST');return value;
}
export async function readFrameDraftSaveContent(client:ApiClient,projectId:string,input:FrameGenerationDraft,signal:AbortSignal){
  const local=captureFrameGenerationDraft(input);if(local.scope.projectId!==projectId)throw new ApiError('INVALID_REQUEST');await assertFrameGenerationSource(local);signal.throwIfAborted();const head=WorkbenchStateSchema.parse(await client.getWorkbenchState(projectId,signal));signal.throwIfAborted();if(head.projectId!==local.head.projectId||head.snapshotRevision!==local.head.snapshotRevision||head.writeVersion!==local.head.writeVersion)throw new ApiError('DRAFT_SOURCE_STALE');
  return frameDraftContent(local,await readVideo(client,projectId,local,signal));
}
/** Restore only a proved same-baseline source; a newer formal frame never becomes the interpretation of old raw input. */
export async function readSavedFrameDraftSource(client:ApiClient,projectId:string,input:WorkbenchDraft,identity:DraftReaderIdentity,signal:AbortSignal){
  const owner=savedDraftOwner(projectId,identity),record=await captureSavedDraft(input,owner,input.draftId);signal.throwIfAborted();if(record.kind!=='generation'||record.archivedAt!==null)throw new ApiError('DRAFT_CONFLICT');
  const head=WorkbenchStateSchema.parse(await client.getWorkbenchState(projectId,signal));signal.throwIfAborted();const b=record.base;if(head.projectId!==b.projectId||head.snapshotRevision!==b.snapshotRevision||head.writeVersion!==b.writeVersion)throw new ApiError('DRAFT_SOURCE_STALE');
  const context=await client.readShotFrameContext(projectId,{expectedProjectId:b.projectId,expectedSnapshotRevision:b.snapshotRevision,expectedWriteVersion:b.writeVersion,...record.body.source},signal);signal.throwIfAborted();
  const local=captureFrameGenerationDraft({...(record.copySource?{schema:'camery.frame-generation-draft/local-v2',copySource:record.copySource}:{schema:'camery.frame-generation-draft/local-v1'}),scope:{tenantId:owner.tenantId,userId:owner.authorId,projectId},head,context,catalog:null,form:record.body.form}),content=frameDraftContent(local,await readVideo(client,projectId,local,signal),record.contextRef);
  if(!jsonEqual(content.base,record.base)||!jsonEqual(content.contextRef,record.contextRef)||!jsonEqual(content.body,record.body)||content.baseRevisions.length!==record.baseRevisions.length||!record.baseRevisions.every(pin=>content.baseRevisions.some(actual=>jsonEqual(actual,pin))))throw new ApiError('BAD_RESPONSE');return {record,local,content};
}
