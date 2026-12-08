import {z} from 'zod';
import {StoryboardWorkbenchSchema,STORYBOARD_WORKBENCH_BYTES,storyboardWorkbenchMatches} from '@camery/ir/storyboard-workbench';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {ShotStructureFormSchema,shotStructureFormMatches} from './shot-structure-form.js';
import {ApiError} from '../api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from '../screenplay-prepare-pending.js';

export const SHOT_STRUCTURE_DRAFT_BYTES=12582912;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export const ShotStructureScopeSchema=z.strictObject({tenantId:Key,userId:Key,projectId:Key});
const Draft=z.strictObject({schema:z.literal('camery.shot-structure-draft/local-v1'),scope:ShotStructureScopeSchema,baseline:WorkbenchStateSchema,projection:StoryboardWorkbenchSchema,form:ShotStructureFormSchema})
  .refine(value=>{const b=value.baseline,p=value.projection,s=p.rhythm.source;return b.schemaVersion==='0.9.0-draft'&&b.projectKey===value.scope.projectId&&s.projectKey===value.scope.projectId&&s.projectId===b.projectId&&s.snapshotRevision===b.snapshotRevision&&s.writeVersion===b.writeVersion&&storyboardWorkbenchMatches(p.rhythm.query,p)&&shotStructureFormMatches(p,value.form);});
export type ShotStructureDraft=z.infer<typeof Draft>;
const bytes=(input:unknown)=>new TextEncoder().encode(JSON.stringify(input)).byteLength,sourceBytes=new WeakMap<object,number>();
/** Raw form edits stay exportable without repeatedly copying the complete immutable projection. */
export function assertStructureDraftBudget(value:ShotStructureDraft){let size=sourceBytes.get(value.projection);if(size===undefined){freezeScreenplayPreparation(value.projection);size=bytes(value.projection);if(size>STORYBOARD_WORKBENCH_BYTES)throw new ApiError('INPUT_LIMIT');sourceBytes.set(value.projection,size);}const {projection:_,...body}=value;if(size+bytes(body)+new TextEncoder().encode(',"projection":').byteLength>SHOT_STRUCTURE_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');}
export function captureStructureDraft(input:unknown):ShotStructureDraft{try{const value=Draft.parse(snapshotJson(input,SHOT_STRUCTURE_DRAFT_BYTES,65536));assertStructureDraftBudget(value);freezeScreenplayPreparation(value);return value;}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('INVALID_REQUEST');}}
export async function readStructureDraft(bytes:Uint8Array){if(bytes.byteLength>SHOT_STRUCTURE_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureStructureDraft(input),{digest,...body}=value.projection,{digest:innerDigest,...inner}=value.projection.rhythm;let outer:string,inside:string;try{outer=await screenplayPreparationHash(body);inside=await screenplayPreparationHash(inner);}catch{throw new ApiError('HASH_FAILED');}if(outer!==digest||inside!==innerDigest)throw new ApiError('INVALID_REQUEST');return value;}
export function exportStructureDraft(input:ShotStructureDraft){const value=captureStructureDraft(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download='shot-structure-draft.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
