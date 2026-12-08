import {z} from 'zod';
import {StableId} from '@camery/ir';
import {WorkbenchCandidateDetailSchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftBaseSchema,WorkbenchDraftContextSchema,WorkbenchDraftHashSchema,WorkbenchDraftRevisionSchema,type WorkbenchDraft} from '@camery/ir/workbench-draft';
import {WorkbenchCompensationOriginSchema} from '@camery/ir/workbench-compensation-origin';
import {WorkbenchCompensationPreviewSchema,WorkbenchCompensationDraftCreateSchema,WORKBENCH_COMPENSATION_BYTES} from '@camery/ir/workbench-compensation';
import {WorkbenchDraftCandidateSubmitSchema} from '@camery/ir/workbench-draft-candidate';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {freezeScreenplayPreparation,screenplayPreparationHash} from '../../screenplay-prepare-pending.js';
import {compensationDraftMatchesCreation} from './compensation-source.js';

export const UNDO_FILE_BYTES=3*1024*1024;
const Scope=WorkbenchDraftOwnerSchema.omit({authorId:true}).extend({userId:WorkbenchDraftOwnerSchema.shape.authorId});
export const CompensationTargetSchema=z.strictObject({scope:Scope,nativeProjectId:StableId,originalChangeId:StableId});
export type CompensationTarget=z.infer<typeof CompensationTargetSchema>;
export type CompensationNavigation=CompensationTarget&{sequence:number};
const ItemIds=WorkbenchCompensationOriginSchema.shape.itemIds;
const Ref=z.strictObject({draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,base:WorkbenchDraftBaseSchema,contextRef:WorkbenchDraftContextSchema,origin:WorkbenchCompensationOriginSchema});
const Common={schema:z.literal('camery.workbench-compensation/local-v1'),target:CompensationTargetSchema};
export const UndoLocalSchema=z.discriminatedUnion('kind',[
  z.strictObject({...Common,kind:z.literal('selection'),preview:WorkbenchCompensationPreviewSchema.nullable(),chosen:z.array(ItemIds.element).max(1024),selectedPreview:WorkbenchCompensationPreviewSchema.nullable()}),
  z.strictObject({...Common,kind:z.literal('create'),command:WorkbenchCompensationDraftCreateSchema}),
  z.strictObject({...Common,kind:z.literal('saved'),reference:Ref}),
  z.strictObject({...Common,kind:z.literal('submit'),command:WorkbenchDraftCandidateSubmitSchema,origin:WorkbenchCompensationOriginSchema,creation:WorkbenchCompensationDraftCreateSchema.optional()}),
]).superRefine((value,ctx)=>{
  const fail=()=>ctx.addIssue({code:'custom',message:'Original compensation scope, source or selection does not agree'}),t=value.target;
  if(value.kind==='selection'){
    if(new Set(value.chosen).size!==value.chosen.length||!value.preview&&(value.chosen.length>0||value.selectedPreview!==null))fail();
    for(const p of [value.preview,value.selectedPreview])if(p&&(p.projectKey!==t.scope.projectId||p.projectId!==t.nativeProjectId||p.originalChangeId!==t.originalChangeId||p.plan.projectId!==t.nativeProjectId||p.plan.originalChangeId!==t.originalChangeId))fail();
    if(value.preview&&value.chosen.some(id=>!value.preview!.plan.items.some(row=>row.itemId===id&&row.status==='compensable')))fail();
    if(value.selectedPreview&&(!value.selectedPreview.selection||value.selectedPreview.planDigest!==value.preview?.planDigest))fail();
  }else if(value.kind==='create'){if(value.command.expectedProjectId!==t.nativeProjectId)fail();}
  else if(value.kind==='saved'){if(value.reference.base.projectId!==t.nativeProjectId||value.reference.origin.originalChangeId!==t.originalChangeId)fail();}
  else{
    if(value.command.expectedProjectId!==t.nativeProjectId||value.origin.originalChangeId!==t.originalChangeId)fail();
    const c=value.creation;if(c&&(c.draftId!==value.command.draftId||c.expectedProjectId!==t.nativeProjectId||c.expectedSnapshotRevision!==value.command.expectedSnapshotRevision||c.expectedWriteVersion!==value.command.expectedWriteVersion||c.planDigest!==value.origin.planDigest||!sameItems(c.itemIds,value.origin.itemIds)))fail();
  }
});
export type UndoLocal=z.infer<typeof UndoLocalSchema>;
export type UndoSelection=Extract<UndoLocal,{kind:'selection'}>;
export type UndoSubmit=Extract<UndoLocal,{kind:'submit'}>;
export function sameItems(left:readonly string[],right:readonly string[]){return jsonEqual([...left].sort(),[...right].sort());}
export function undoScopeKey(scope:CompensationTarget['scope']){return JSON.stringify([scope.tenantId,scope.userId,scope.projectId]);}
export function captureCompensationTarget(input:unknown){const value=CompensationTargetSchema.parse(snapshotJson(input,4096,1024));freezeScreenplayPreparation(value);return value;}
export function captureUndoLocal(input:unknown):UndoLocal{
  const value=UndoLocalSchema.parse(snapshotJson(input,UNDO_FILE_BYTES,65536));
  if(value.kind==='selection')for(const p of [value.preview,value.selectedPreview])if(p)snapshotJson(p,WORKBENCH_COMPENSATION_BYTES,65536);
  if(value.kind==='create')snapshotJson(value.command,65536,65536);freezeScreenplayPreparation(value);return value;
}
export async function readUndoLocal(file:File){
  if(file.size>UNDO_FILE_BYTES)throw new Error('UNDO_FILE_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>UNDO_FILE_BYTES)throw new Error('UNDO_FILE_LIMIT');
  const value=captureUndoLocal(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  if(value.kind==='selection')for(const p of [value.preview,value.selectedPreview])if(p&&await screenplayPreparationHash(p.plan)!==p.planDigest)throw new Error('UNDO_PLAN_DIGEST');return value;
}
export function exportUndoLocal(input:UndoLocal){const value=captureUndoLocal(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`compensation-${value.kind}-${value.target.originalChangeId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
export function savedUndoReference(target:CompensationTarget,draft:WorkbenchDraft):Extract<UndoLocal,{kind:'saved'}>{
  if(draft.kind!=='content'||!draft.origin||draft.body.kind!=='shot_fields'||draft.body.form!==null||draft.ownerScope.tenantId!==target.scope.tenantId||draft.ownerScope.projectId!==target.scope.projectId||draft.ownerScope.authorId!==target.scope.userId||draft.base.projectId!==target.nativeProjectId||draft.origin.originalChangeId!==target.originalChangeId)throw new Error('UNDO_DRAFT_SOURCE');
  return captureUndoLocal({schema:'camery.workbench-compensation/local-v1',kind:'saved',target,reference:{draftId:draft.draftId,draftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,base:draft.base,contextRef:draft.contextRef,origin:draft.origin}}) as Extract<UndoLocal,{kind:'saved'}>;
}
export function freezeUndoCreation(value:UndoSelection,projection:StoryboardWorkbench,draftId:string,requestKey:string):UndoLocal{
  const p=value.preview,selected=value.selectedPreview,s=projection.rhythm.source;
  if(!p||!selected?.selection||selected.selection.status!=='candidate'||!sameItems(selected.selection.itemIds,value.chosen)||selected.planDigest!==p.planDigest||s.projectKey!==value.target.scope.projectId||s.projectId!==value.target.nativeProjectId||s.packageId!==p.plan.packageId||s.snapshotRevision!==p.plan.snapshotRevision||s.writeVersion!==p.plan.writeVersion||selected.selection.edits.some(edit=>!s.shots.some(shot=>shot.id===edit.shot.id&&shot.version===edit.shot.version)))throw new Error('UNDO_SELECTION_SOURCE');
  return captureUndoLocal({schema:value.schema,kind:'create',target:value.target,command:{...projection.rhythm.query,draftId,requestKey,projectionDigest:projection.digest,planDigest:p.planDigest,itemIds:selected.selection.itemIds}});
}
export function freezeUndoSubmission(value:UndoLocal,draft:WorkbenchDraft,applicationId:string):UndoLocal{
  const ref=savedUndoReference(value.target,draft);if(draft.archivedAt!==null)throw new Error('UNDO_DRAFT_ARCHIVED');
  if(value.kind==='saved'&&!jsonEqual(ref.reference,value.reference)||value.kind==='create'&&!compensationDraftMatchesCreation(draft,value.target.originalChangeId,value.command))throw new Error('UNDO_DRAFT_REFERENCE');
  return captureUndoLocal({schema:value.schema,kind:'submit',target:value.target,origin:ref.reference.origin,command:{draftId:draft.draftId,applicationId,expectedProjectId:draft.base.projectId,expectedDraftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,expectedSnapshotRevision:draft.base.snapshotRevision,expectedWriteVersion:draft.base.writeVersion},...(value.kind==='create'?{creation:value.command}:{})});
}
export function captureCompensationCandidate(input:unknown,value:UndoSubmit):WorkbenchCandidateDetail{
  const c=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536)),t=value.target,q=value.command;
  if(!c.managed||c.source.kind!=='manual'||c.authorKind!=='user'||c.authorKey!==t.scope.userId||c.projectKey!==t.scope.projectId||c.applicationId!==q.applicationId||c.scope.kind!=='project'||c.scope.id!==t.nativeProjectId||c.baseRevision!==q.expectedSnapshotRevision||c.baseWriteVersion!==q.expectedWriteVersion||!jsonEqual(c.compensation,value.origin)||!jsonEqual(c.authorDraft,{draftId:q.draftId,draftRevision:q.expectedDraftRevision,bodyDigest:q.bodyDigest,bodyKind:'shot_fields'}))throw new Error('UNDO_CANDIDATE_ORIGINAL');freezeScreenplayPreparation(c);return c;
}
