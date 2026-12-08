import type {WorkbenchDraftPreviewPage} from '@camery/ir/workbench-draft-preview';
import type {ShotStructureForm} from '@camery/ir/storyboard-edit-form';
import {ApiError,type ApiClient} from '../api.js';
import type {WorkbenchDraftCopySource} from './draft-copy-source.js';
import {captureStructureDraft} from './shot-structure-draft.js';
import {shotStructureDraftContent,linkedWorkbenchDraftCopy} from './draft-content.js';

export type StructureCopyIdentityProof=WorkbenchDraftPreviewPage['structureIdentities'];
export interface StructureCopyChoices{targetId:string;endId:string;templateId:string;inputAccepted:boolean;identityChoice:'undecided'|'keep'|'new';ids:string[];proof:StructureCopyIdentityProof|null}
export const originalStructureParts=(source:WorkbenchDraftCopySource)=>{if(source.original.body.kind!=='shot_structure')throw new ApiError('INVALID_REQUEST');const form=source.original.body.form;return form.kind==='split'?form.parts:[form.into];};
export function structureCopyShots(source:WorkbenchDraftCopySource){const scope=source.original.contextRef.scope;return source.projection.rhythm.source.shots.filter(shot=>scope.kind!=='scene'||shot.scene_id===scope.id);}
export async function readStructureCopyIdentityProof(client:ApiClient,source:WorkbenchDraftCopySource,ids:string[],identity:{tenantId:string;userId:string},signal:AbortSignal){
  const draft=source.original,page=await client.previewWorkbenchDraft(draft.ownerScope.projectId,draft,{expectedDraftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,expectedSnapshotRevision:source.head.snapshotRevision,expectedWriteVersion:source.head.writeVersion,section:'read_set',limit:1,structureIds:ids},identity,signal);signal.throwIfAborted();return page.structureIdentities;
}
/** This copies unfinished input only. Valid durations, references and migration remain the later native preview's responsibility. */
export function buildDraftStructureCopy(source:WorkbenchDraftCopySource,choices:StructureCopyChoices){
  const original=source.original,body=original.body;if(body.kind!=='shot_structure')throw new ApiError('INVALID_REQUEST');
  if(!choices.inputAccepted)throw new ApiError('COPY_INPUT_DECISION_REQUIRED');
  const parts=originalStructureParts(source);if(choices.identityChoice==='undecided'||choices.ids.length!==parts.length||new Set(choices.ids).size!==parts.length)throw new ApiError('COPY_ID_DECISION_REQUIRED');
  if(choices.identityChoice==='keep'&&choices.ids.some((id,index)=>id!==parts[index]!.id))throw new ApiError('INVALID_REQUEST');
  if(!choices.proof||choices.proof.length!==parts.length||choices.proof.some((row,index)=>row.id!==choices.ids[index]))throw new ApiError('COPY_ID_PROOF_REQUIRED');
  if(choices.proof.some(row=>row.state==='in_native_history'))throw new ApiError('COPY_ID_OCCUPIED');
  const shots=structureCopyShots(source),target=shots.find(shot=>shot.id===choices.targetId);if(!target)throw new ApiError('COPY_TARGET_DECISION_REQUIRED');
  const pin=(shot:{id:string;version:number})=>({id:shot.id,version:shot.version}),rebasedParts=parts.map((part,index)=>({...part,id:choices.ids[index]!}));let form:ShotStructureForm;
  if(body.form.kind==='split')form={kind:'split',target:pin(target),parts:rebasedParts};
  else{
    // Empty means no decision; 'unfinished' is an explicit choice to preserve an incomplete selector in the new copy.
    const selected=(id:string)=>{if(id==='unfinished')return null;if(!id)throw new ApiError('COPY_RANGE_DECISION_REQUIRED');const shot=shots.find(row=>row.id===id&&row.scene_id===target.scene_id);if(!shot)throw new ApiError('COPY_RANGE_DECISION_REQUIRED');return pin(shot);};
    form={kind:'merge',start:pin(target),end:selected(choices.endId),template:selected(choices.templateId),into:rebasedParts[0]!};
  }
  const local=captureStructureDraft({schema:'camery.shot-structure-draft/local-v1',scope:{tenantId:original.ownerScope.tenantId,userId:original.ownerScope.authorId,projectId:original.ownerScope.projectId},baseline:source.head,projection:source.projection,form});
  return linkedWorkbenchDraftCopy(shotStructureDraftContent(source.projection,local.form),original);
}
