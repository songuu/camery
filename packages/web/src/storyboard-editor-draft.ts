import {z} from 'zod';
import {StableId} from '@camery/ir';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {StoryboardEditableObjectSchema,StoryboardNativeEditSchema,StoryboardNativePrepareCommandSchema,STORYBOARD_NATIVE_COMMAND_BYTES} from '@camery/ir/storyboard-native-prepare';
import {jsonEqual,storyboardEditId} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {StoryboardSourceRowSchema,StoryboardReadCollectionSchema,StoryboardFormFieldsSchema,STORYBOARD_SOURCE_BYTES,type FormField} from './storyboard-editor-data.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const STORYBOARD_EDITOR_DRAFT_BYTES=3_145_728,STORYBOARD_EDITOR_FIELDS_BYTES=524_288;
const schema='camery.storyboard-editor-draft/local-v1' as const;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Form=z.strictObject({collection:z.enum(['segments','shot_takes','panels']),id:StableId,original:StoryboardEditableObjectSchema.nullable(),fields:StoryboardFormFieldsSchema});
const Queued=z.strictObject({edit:StoryboardNativeEditSchema,original:StoryboardEditableObjectSchema.nullable(),proposed:StoryboardEditableObjectSchema.nullable()});
const Stage=z.strictObject({scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),head:WorkbenchStateSchema,bank:z.array(StoryboardSourceRowSchema).max(1000),pages:z.partialRecord(StoryboardReadCollectionSchema,z.strictObject({total:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),nextCursor:z.string().min(1).max(4096).nullable()})),form:Form.nullable(),queue:z.array(Queued).max(128)});
const Draft=z.strictObject({schema:z.literal(schema),stage:Stage});
export type StoryboardEditorStage=z.infer<typeof Stage>;
type Budget={total:number;fields:number};
// Only recursively frozen captures enter this cache; field updates can spend their exact JSON-byte delta.
const budgets=new WeakMap<StoryboardEditorStage,Budget>();
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).byteLength;
function invalid():never{throw new ApiError('INVALID_REQUEST');}
function boundary(problem:unknown):never{if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
function captured(value:StoryboardEditorStage):StoryboardEditorStage{
  if(value.head.projectKey!==value.scope.projectId||value.head.schemaVersion!=='0.9.0-draft')invalid();
  snapshotJson(value.head,32768,128);snapshotJson(value.bank,STORYBOARD_SOURCE_BYTES,65536);
  const bank=new Map(value.bank.map(row=>[row.value.id,row]));if(bank.size!==value.bank.length)invalid();
  const used=new Set<string>();
  for(const item of value.queue){
    const edit=item.edit,id=storyboardEditId(edit),before=item.original;
    if(used.has(id))invalid();used.add(id);
    if(edit.change.kind==='create'){if(before!==null||bank.has(id)||edit.change.value.version!==1)invalid();}
    else{
      if(!before||before.collection!==edit.collection||before.value.id!==id||!jsonEqual(bank.get(id),before))invalid();
      if(before.value.version!==(edit.change.kind==='remove'?edit.change.target.version:edit.change.expectedVersion))invalid();
      if(edit.change.kind==='revise'&&(edit.change.value.version!==edit.change.expectedVersion||edit.change.expectedVersion>=Number.MAX_SAFE_INTEGER))invalid();
    }
    if(before)snapshotJson(before,262144,65536);
    const proposed=edit.change.kind==='remove'?null:StoryboardEditableObjectSchema.parse({collection:edit.collection,value:{...edit.change.value,version:edit.change.kind==='create'?1:edit.change.expectedVersion+1}});
    if(!jsonEqual(proposed,item.proposed))invalid();
  }
  if(value.form){
    const form=value.form;if(form.original){if(form.original.collection!==form.collection||form.original.value.id!==form.id||!jsonEqual(bank.get(form.id),form.original))invalid();snapshotJson(form.original,262144,65536);}else if(bank.has(form.id))invalid();
    snapshotJson(form.fields,STORYBOARD_EDITOR_FIELDS_BYTES,65536);
  }
  if(value.queue.length){
    const command={applicationId:'storyboard-'+storyboardEditId(value.queue[0]!.edit),expectedProjectId:value.head.projectId,expectedSnapshotRevision:value.head.snapshotRevision,expectedWriteVersion:value.head.writeVersion,edits:value.queue.map(item=>item.edit)};
    snapshotJson(command,STORYBOARD_NATIVE_COMMAND_BYTES,65536);StoryboardNativePrepareCommandSchema.parse(command);
  }
  const total=bytes({schema,stage:value});if(total>STORYBOARD_EDITOR_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');
  freezeScreenplayPreparation(value);budgets.set(value,{total,fields:value.form?bytes(value.form.fields):0});return value;
}
export function captureStoryboardStage(input:unknown):StoryboardEditorStage{
  try{
    if(input!==null&&typeof input==='object'&&budgets.has(input as StoryboardEditorStage))return input as StoryboardEditorStage;
    return captured(Stage.parse(snapshotJson(input,STORYBOARD_EDITOR_DRAFT_BYTES,65536)));
  }catch(problem){return boundary(problem);}
}
/** Preserve the existing v1 export shape. A file is local intent, not a server source/permission receipt. */
export function captureStoryboardEditorDraft(input:unknown){
  try{const value=Draft.parse(snapshotJson(input,STORYBOARD_EDITOR_DRAFT_BYTES,65536));return {schema,stage:captured(value.stage)};}catch(problem){return boundary(problem);}
}
export function readStoryboardEditorDraft(data:Uint8Array){
  if(data.byteLength>STORYBOARD_EDITOR_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;
  try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));}catch{throw new ApiError('INVALID_REQUEST');}return captureStoryboardEditorDraft(input);
}
export function replaceStoryboardField(input:StoryboardEditorStage,field:FormField,text:string):StoryboardEditorStage{
  try{
    const value=captureStoryboardStage(input);if(!value.form)invalid();
    const fields=StoryboardFormFieldsSchema.parse(snapshotJson({...value.form.fields,[field]:text},STORYBOARD_EDITOR_FIELDS_BYTES,65536)),previous=budgets.get(value)!;
    const fieldBytes=bytes(fields),total=previous.total-previous.fields+fieldBytes;if(total>STORYBOARD_EDITOR_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');
    freezeScreenplayPreparation(fields);const form=Object.freeze({...value.form,fields}),next=Object.freeze({...value,form});budgets.set(next,{total,fields:fieldBytes});return next;
  }catch(problem){return boundary(problem);}
}
export function exportStoryboardEditorDraft(input:StoryboardEditorStage){
  const stage=captureStoryboardStage(input),url=URL.createObjectURL(new Blob([JSON.stringify({schema,stage})],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download='storyboard-editor-draft.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
