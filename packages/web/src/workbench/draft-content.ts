import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import type {ShotRevisionEdit} from '@camery/ir/shot-revision';
import type {ShotFieldForm,ShotStructureForm} from '@camery/ir/storyboard-edit-form';
import type {WorkbenchDraftPut,WorkbenchDraft} from '@camery/ir/workbench-draft';
import {captureDraftSaveCommand} from './saved-draft.js';

export interface WorkbenchDraftSource{token:object;baseKey:string;dirty:boolean;contextRef?:WorkbenchDraft['contextRef'];capture:()=>WorkbenchDraftPut}
export const workbenchDraftBaseKey=(value:Pick<WorkbenchDraft,'base'|'body'>)=>JSON.stringify([value.base.projectionDigest,value.body.kind]);
function content(projection:StoryboardWorkbench,body:Extract<WorkbenchDraftPut,{kind:'content'}>['body']):WorkbenchDraftPut{const q=projection.rhythm.query,s=projection.rhythm.source;return captureDraftSaveCommand({kind:'content',contextRef:{scope:{kind:'episode',id:q.episode.id},episode:q.episode,rendition:q.rendition,focusObjectId:null},base:{projectId:s.projectId,packageId:s.packageId,snapshotRevision:s.snapshotRevision,writeVersion:s.writeVersion,projectionDigest:projection.digest,timing:q.timing},baseRevisions:projection.readSet,body,expectedDraftRevision:null});}
/** Persist only structured edits and pins; the complete local source stays in memory or its separate export file. */
export function shotFieldDraftContent(projection:StoryboardWorkbench,edits:ShotRevisionEdit[],form:ShotFieldForm|null,contextRef?:WorkbenchDraft['contextRef']){const value=content(projection,{kind:'shot_fields',edits,form});return contextRef?captureDraftSaveCommand({...value,contextRef}):value;}
export function shotStructureDraftContent(projection:StoryboardWorkbench,form:ShotStructureForm){return content(projection,{kind:'shot_structure',form});}
export function linkedWorkbenchDraftCopy(content:WorkbenchDraftPut,original:WorkbenchDraft){const ids=new Set(content.baseRevisions.map(pin=>pin.id));return captureDraftSaveCommand({...content,contextRef:{...content.contextRef,scope:original.contextRef.scope,focusObjectId:original.contextRef.focusObjectId&&ids.has(original.contextRef.focusObjectId)?original.contextRef.focusObjectId:null},supersedesDraftId:original.draftId,copySource:{draftId:original.draftId,draftRevision:original.draftRevision,bodyDigest:original.bodyDigest}});}
export function savedDraftContent(value:WorkbenchDraft){return {kind:value.kind,contextRef:value.contextRef,base:value.base,baseRevisions:value.baseRevisions,body:value.body,...(value.supersedesDraftId===undefined?{}:{supersedesDraftId:value.supersedesDraftId}),...(value.copySource===undefined?{}:{copySource:value.copySource})};}
