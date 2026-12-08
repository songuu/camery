import {WorkbenchStateSchema} from '@camery/ir/workbench';
import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import {ApiError,type ApiClient} from '../api.js';

/** Re-read a real complete projection at the saved baseline; never substitute a newer source for an old body. */
export async function readSavedDraftSource(client:ApiClient,projectId:string,record:WorkbenchDraft,signal:AbortSignal){if(record.kind!=='content')throw new ApiError('INVALID_REQUEST');
  const head=WorkbenchStateSchema.parse(await client.getWorkbenchState(projectId,signal)),b=record.base,c=record.contextRef;signal.throwIfAborted();
  if(head.projectKey!==projectId||head.projectId!==b.projectId||head.schemaVersion!=='0.9.0-draft'||head.snapshotRevision!==b.snapshotRevision||head.writeVersion!==b.writeVersion)throw new ApiError('DRAFT_SOURCE_STALE');
  const projection=await client.readStoryboardWorkbench(projectId,{expectedProjectId:b.projectId,expectedSnapshotRevision:b.snapshotRevision,expectedWriteVersion:b.writeVersion,episode:c.episode,rendition:c.rendition,timing:b.timing},signal);signal.throwIfAborted();
  const key=(row:{id:string;version:number})=>row.id+'/'+row.version,pins=new Set(projection.readSet.map(key));
  if(projection.digest!==b.projectionDigest||projection.rhythm.source.packageId!==b.packageId||pins.size!==record.baseRevisions.length||record.baseRevisions.some(row=>!pins.has(key(row))))throw new ApiError('BAD_RESPONSE');
  if(c.scope.kind==='scene'){
    const form=record.body.kind==='shot_structure'?record.body.form:null,targets=form?form.kind==='split'?[form.target]:[form.start,...(form.end?[form.end]:[]),...(form.template?[form.template]:[])]:record.body.kind==='shot_fields'?[...record.body.edits.map(row=>row.shot),...(record.body.form?[record.body.form.shot]:[])]:[];
    const shots=new Map(projection.rhythm.source.shots.map(row=>[key(row),row]));if(!projection.rhythm.source.scenes.some(row=>row.id===c.scope.id)||targets.some(row=>shots.get(key(row))?.scene_id!==c.scope.id))throw new ApiError('BAD_RESPONSE');
  }
  return {head,projection};
}
