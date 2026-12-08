import {z} from 'zod';
import {StoryboardWorkbenchSchema,STORYBOARD_WORKBENCH_BYTES,storyboardWorkbenchMatches} from '@camery/ir/storyboard-workbench';
import {ShotRevisionEditSchema,previewShotRevisions,applyShotRevisionFields,SHOT_REVISION_SHOT_BYTES} from '@camery/ir/shot-revision';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {WorkbenchDraftContextSchema} from '@camery/ir/workbench-draft';
import {snapshotJson} from '@camery/methods/json';
import {ShotFieldFormSchema} from './editing.js';
import {StoryboardSelectionSchema} from './selection.js';
import {assertFieldRange,defaultFieldContext,type WorkbenchFieldContext} from './field-range.js';
import {ApiError} from '../api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from '../screenplay-prepare-pending.js';

export const SHOT_DRAFT_BYTES=12582912;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Fields={scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),head:WorkbenchStateSchema,projection:StoryboardWorkbenchSchema,edits:z.array(ShotRevisionEditSchema).max(128),form:ShotFieldFormSchema.nullable(),selection:StoryboardSelectionSchema,view:z.enum(['board','table','timeline']),page:z.int().nonnegative().max(10000)};
const Legacy=z.strictObject({schema:z.literal('camery.storyboard-shot-draft/local-v1'),...Fields}),Scoped=z.strictObject({schema:z.literal('camery.storyboard-shot-draft/local-v2'),...Fields,contextRef:WorkbenchDraftContextSchema});
export function shotDraftContext(value:z.infer<typeof Legacy>|z.infer<typeof Scoped>):WorkbenchFieldContext{return value.schema==='camery.storyboard-shot-draft/local-v2'?value.contextRef:defaultFieldContext(value.projection);}
const Draft=z.discriminatedUnion('schema',[Legacy,Scoped]).refine(value=>{const p=value.projection,s=p.rhythm.source,b=value.head;try{assertFieldRange(p,shotDraftContext(value),value.edits,value.form,value.selection);}catch{return false;}return value.scope.projectId===b.projectKey&&b.schemaVersion==='0.9.0-draft'&&s.projectKey===b.projectKey&&s.projectId===b.projectId&&s.snapshotRevision===b.snapshotRevision&&s.writeVersion===b.writeVersion&&storyboardWorkbenchMatches(p.rhythm.query,p);});
export type ShotDraft=z.infer<typeof Draft>;
const byteLength=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).byteLength;
const projectionBudgets=new WeakMap<object,{bytes:number;edits:WeakSet<object>}>();
/** Cache only immutable source/patch bytes; unfinished text is bounded without copying the entire source on every keystroke. */
export function assertShotDraftBudget(value:ShotDraft){
  assertFieldRange(value.projection,shotDraftContext(value),value.edits,value.form,value.selection);
  let budget=projectionBudgets.get(value.projection);if(!budget){freezeScreenplayPreparation(value.projection);const bytes=byteLength(value.projection);if(bytes>STORYBOARD_WORKBENCH_BYTES)throw new ApiError('INPUT_LIMIT');budget={bytes,edits:new WeakSet()};projectionBudgets.set(value.projection,budget);}
  const {projection:_,selection:_selection,view:_view,page:_page,...body}=value;
  // Selection is at most two ULID/version pins; reserve 512 bytes for all supported selection/view/page variants.
  if(byteLength(body)+budget.bytes+new TextEncoder().encode(',"projection":').byteLength+512>SHOT_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');
  for(const edit of value.edits)if(!budget.edits.has(edit)){const before=value.projection.rhythm.source.shots.find(row=>row.id===edit.shot.id&&row.version===edit.shot.version);if(!before)throw new ApiError('INVALID_REQUEST');const after=applyShotRevisionFields(before,edit.fields);if(byteLength(before)>SHOT_REVISION_SHOT_BYTES||byteLength(after)>SHOT_REVISION_SHOT_BYTES)throw new ApiError('INPUT_LIMIT');freezeScreenplayPreparation(edit);budget.edits.add(edit);}
}
export function captureShotDraft(input:unknown):ShotDraft{try{const value=Draft.parse(snapshotJson(input,SHOT_DRAFT_BYTES,65536));snapshotJson(value.projection,STORYBOARD_WORKBENCH_BYTES,65536);previewShotRevisions(value.projection,value.edits);assertShotDraftBudget(value);freezeScreenplayPreparation(value);return value;}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('INVALID_REQUEST');}}
export async function readShotDraft(bytes:Uint8Array){if(bytes.byteLength>SHOT_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}if(input&&typeof input==='object'&&'schema'in input&&typeof input.schema==='string'&&input.schema.startsWith('camery.storyboard-shot-draft/local-v')&&!['camery.storyboard-shot-draft/local-v1','camery.storyboard-shot-draft/local-v2'].includes(input.schema))throw new ApiError('UNSUPPORTED_DRAFT_SCHEMA');const value=captureShotDraft(input),{digest,...body}=value.projection,{digest:rhythmDigest,...rhythmBody}=value.projection.rhythm;let actual:string,inner:string;try{actual=await screenplayPreparationHash(body);inner=await screenplayPreparationHash(rhythmBody);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest||inner!==rhythmDigest)throw new ApiError('INVALID_REQUEST');return value;}
export function exportShotDraft(input:ShotDraft){const value=captureShotDraft(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download='storyboard-shot-draft.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
