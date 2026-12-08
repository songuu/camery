import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import type {WorkbenchState} from '@camery/ir/workbench';
import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import type {WorkbenchDraftPreviewPage,WorkbenchDraftShotComparison} from '@camery/ir/workbench-draft-preview';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {ApiError,type ApiClient} from '../api.js';
import {freezeScreenplayPreparation} from '../screenplay-prepare-pending.js';

export interface WorkbenchDraftCopySource{original:WorkbenchDraft;head:WorkbenchState;projection:StoryboardWorkbench;rows:WorkbenchDraftShotComparison[];mergeRange:WorkbenchDraftPreviewPage['mergeRange'];structureIdentities:WorkbenchDraftPreviewPage['structureIdentities']}
const pinKey=(pin:{id:string;version:number})=>pin.id+'/'+pin.version;
/** Every copy uses one real head and the same owned baseline across all comparison pages. */
export async function readWorkbenchDraftCopySource(client:ApiClient,projectId:string,original:WorkbenchDraft,identity:{tenantId:string;userId:string},signal:AbortSignal):Promise<WorkbenchDraftCopySource>{
  if(original.kind!=='content')throw new ApiError('INVALID_REQUEST');
  if(original.ownerScope.tenantId!==identity.tenantId||original.ownerScope.projectId!==projectId||original.ownerScope.authorId!==identity.userId)throw new ApiError('INVALID_REQUEST');
  const head=await client.getWorkbenchState(projectId,signal);signal.throwIfAborted();if(head.schemaVersion!=='0.9.0-draft'||head.projectId!==original.base.projectId)throw new ApiError('DRAFT_CONFLICT');
  const [episodes,renditions]=await Promise.all([client.readWorkbenchObjectHistory(projectId,'episodes',original.contextRef.episode.id,{expectedRevision:head.snapshotRevision,limit:1},signal),client.readWorkbenchObjectHistory(projectId,'renditions',original.contextRef.rendition.id,{expectedRevision:head.snapshotRevision,limit:1},signal)]);signal.throwIfAborted();
  for(const history of [episodes,renditions])if(history.projectId!==head.projectId||history.writeVersion!==head.writeVersion||history.items.length!==1||history.items[0]!.deleted)throw new ApiError('DRAFT_CONFLICT');
  const episode=StoryboardPackageV09.shape.episodes.element.parse(episodes.items[0]!.value),rendition=StoryboardPackageV09.shape.renditions.element.parse(renditions.items[0]!.value);
  if(episode.id!==original.contextRef.episode.id||rendition.id!==original.contextRef.rendition.id||rendition.kind!=='video')throw new ApiError('BAD_RESPONSE');
  const projection=await client.readStoryboardWorkbench(projectId,{expectedProjectId:head.projectId,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,episode:{id:episode.id,version:episode.version},rendition:{id:rendition.id,version:rendition.version},timing:original.base.timing},signal);signal.throwIfAborted();
  if(projection.rhythm.source.packageId!==original.base.packageId||!jsonEqual(projection.rhythm.source.episode,episode)||!jsonEqual(projection.rhythm.source.rendition,rendition)||original.contextRef.scope.kind==='scene'&&!projection.rhythm.source.scenes.some(scene=>scene.id===original.contextRef.scope.id))throw new ApiError('DRAFT_CONFLICT');
  const body=original.body,declared=body.kind==='shot_fields'?[...body.edits.map(edit=>edit.shot),...(body.form?[body.form.shot]:[])]:body.form.kind==='split'?[body.form.target]:[body.form.start,...(body.form.end?[body.form.end]:[]),...(body.form.template?[body.form.template]:[])],wanted=new Set(declared.map(pinKey)),merge=body.kind==='shot_structure'&&body.form.kind==='merge';
  const rows:WorkbenchDraftShotComparison[]=[],seen=new Set<string>(),cursors=new Set<string>();let cursor:string|undefined,first:WorkbenchDraftPreviewPage|null=null;
  do{
    const page=await client.previewWorkbenchDraft(projectId,original,{expectedDraftRevision:original.draftRevision,bodyDigest:original.bodyDigest,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,section:'shots',limit:20,...(cursor?{cursor}:{})},identity,signal);signal.throwIfAborted();
    if(page.section!=='shots'||(!merge&&page.total!==wanted.size)||merge&&(page.total<wanted.size||page.total>17)||first&&(page.total!==first.total||page.mergeRange!==first.mergeRange||!jsonEqual(page.structureIdentities,first.structureIdentities)))throw new ApiError('BAD_RESPONSE');
    first??=page;for(const row of page.items){const key=pinKey(row.pin);if(!merge&&!wanted.has(key)||seen.has(key))throw new ApiError('BAD_RESPONSE');seen.add(key);rows.push(row);}
    if(rows.length>page.total)throw new ApiError('BAD_RESPONSE');cursor=page.nextCursor??undefined;if(cursor){if(cursors.has(cursor)||!page.items.length)throw new ApiError('BAD_RESPONSE');cursors.add(cursor);}
  }while(cursor);
  if(!first||rows.length!==first.total||[...wanted].some(key=>!seen.has(key)))throw new ApiError('BAD_RESPONSE');
  const current=new Map(projection.rhythm.source.shots.map(shot=>[shot.id,shot]));for(const row of rows)if(current.has(row.pin.id)&&!jsonEqual(current.get(row.pin.id),row.current))throw new ApiError('BAD_RESPONSE');
  const source={original,head,projection,rows,mergeRange:first.mergeRange,structureIdentities:first.structureIdentities};try{snapshotJson(source,33554432,65536);}catch{throw new ApiError('INPUT_LIMIT');}freezeScreenplayPreparation(source);return source;
}
