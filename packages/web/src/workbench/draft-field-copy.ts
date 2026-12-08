import type {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import type {z} from 'zod';
import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import {ShotRevisionFieldsSchema,type ShotRevisionFields,type ShotRevisionEdit} from '@camery/ir/shot-revision';
import {ApiError,type ApiClient} from '../api.js';
import {readWorkbenchDraftCopySource,type WorkbenchDraftCopySource} from './draft-copy-source.js';
import {shotFieldDraftContent,linkedWorkbenchDraftCopy} from './draft-content.js';
import {captureShotDraft} from './shot-draft.js';
import {emptyStoryboardSelection} from './selection.js';

type Shot=z.infer<typeof NativeShotSchema>;
export type CopyField=keyof ShotRevisionFields;
export type CopyChoice='draft'|'formal';
export type RawCopyChoice='undecided'|'carry'|'omit';
export type DraftFieldCopySource=WorkbenchDraftCopySource;
const pinKey=(pin:{id:string;version:number})=>pin.id+'/'+pin.version;
export const copyChoiceKey=(id:string,field:CopyField)=>id+'/'+field;
export const copyFieldLabels:Record<CopyField,string>={displayNo:'显示编号',visualPurpose:'画面目的',action:'动作',plannedSeconds:'计划秒数',continuityBreak:'连续性断点',productionTier:'制作方式',orderKey:'顺序'};
function fieldValue(shot:Shot,field:CopyField){switch(field){case 'displayNo':return shot.display_no??null;case 'visualPurpose':return shot.visual_purpose;case 'action':return shot.action;case 'plannedSeconds':return shot.duration.planned;case 'continuityBreak':return shot.continuity_break;case 'productionTier':return shot.production_tier??null;case 'orderKey':return shot.order_key;}}
export function copyCurrentShots(source:DraftFieldCopySource){const scope=source.original.contextRef.scope;return new Map(source.projection.rhythm.source.shots.filter(shot=>scope.kind!=='scene'||shot.scene_id===scope.id).map(shot=>[shot.id,shot]));}

/** Field copies share the exact source reader with structure copies. */
export async function readDraftFieldCopySource(client:ApiClient,projectId:string,original:WorkbenchDraft,identity:{tenantId:string;userId:string},signal:AbortSignal):Promise<DraftFieldCopySource>{
  if(original.body.kind!=='shot_fields')throw new ApiError('INVALID_REQUEST');return readWorkbenchDraftCopySource(client,projectId,original,identity,signal);
}

export function draftFieldCopyRows(source:DraftFieldCopySource){
  const body=source.original.body;if(body.kind!=='shot_fields')throw new ApiError('INVALID_REQUEST');const rows=new Map(source.rows.map(row=>[pinKey(row.pin),row])),current=copyCurrentShots(source);
  return body.edits.flatMap(edit=>{const row=rows.get(pinKey(edit.shot));if(!row?.local)throw new ApiError('BAD_RESPONSE');return (Object.keys(edit.fields) as CopyField[]).map(field=>{const base=fieldValue(row.original,field),local=fieldValue(row.local!,field),formal=row.current?fieldValue(row.current,field):null,state=local===formal?'same' as const:local===base?'formal_only' as const:formal===base?'local_only' as const:'conflict' as const;return {shot:edit.shot,field,base,local,formal,available:current.has(edit.shot.id),state,automatic:state==='conflict'?null:state==='local_only'?'draft' as const:'formal' as const};});});
}

/** Resolve only closed applied fields. Incomplete raw text is carried separately after its own explicit decision. */
export function buildDraftFieldCopy(source:DraftFieldCopySource,choices:Record<string,CopyChoice>,omitted:Record<string,boolean>,rawChoice:RawCopyChoice){
  const original=source.original,body=original.body;if(body.kind!=='shot_fields')throw new ApiError('INVALID_REQUEST');
  const current=copyCurrentShots(source),values=new Map<string,Record<string,unknown>>();
  for(const row of draftFieldCopyRows(source)){
    if(!row.available){if(!omitted[row.shot.id])throw new ApiError('COPY_SHOT_DECISION_REQUIRED');continue;}
    const decision=choices[copyChoiceKey(row.shot.id,row.field)]??row.automatic;if(!decision)throw new ApiError('COPY_FIELD_DECISION_REQUIRED');
    const value=decision==='draft'?row.local:row.formal,shot=current.get(row.shot.id)!;if(value===fieldValue(shot,row.field))continue;const patch=values.get(shot.id)??{};patch[row.field]=value;values.set(shot.id,patch);
  }
  const edits:ShotRevisionEdit[]=[...values].map(([id,fields])=>({shot:{id,version:current.get(id)!.version},fields:ShotRevisionFieldsSchema.parse(fields)}));
  let form:typeof body.form=null;if(body.form){if(rawChoice==='undecided')throw new ApiError('COPY_RAW_DECISION_REQUIRED');if(rawChoice==='carry'){const shot=current.get(body.form.shot.id);if(!shot)throw new ApiError('COPY_RAW_TARGET_UNAVAILABLE');form={...body.form,shot:{id:shot.id,version:shot.version}};}}
  // A saved copy must fit the same complete local editor contract that will restore it later.
  const command=linkedWorkbenchDraftCopy(shotFieldDraftContent(source.projection,edits,form),original);
  captureShotDraft({schema:'camery.storyboard-shot-draft/local-v2',contextRef:command.contextRef,scope:{tenantId:original.ownerScope.tenantId,userId:original.ownerScope.authorId,projectId:original.ownerScope.projectId},head:source.head,projection:source.projection,edits,form,selection:emptyStoryboardSelection(),view:'table',page:0});
  return command;
}
