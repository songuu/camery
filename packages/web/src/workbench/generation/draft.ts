import {z} from 'zod';
import {ShotFrameContextSchema,shotFrameContextMatches,SHOT_FRAME_CONTEXT_BYTES} from '@camery/ir/shot-frame-context';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {ModeCapabilityCatalogSchema} from '@camery/ir/model-shootability';
import {FrameGenerationFormSchema,type FrameGenerationForm} from '@camery/ir/frame-generation-draft';
import {WorkbenchDraftCopySourceSchema} from '@camery/ir/workbench-draft';
export {FrameGenerationFormSchema,type FrameGenerationForm} from '@camery/ir/frame-generation-draft';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from '../../api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from '../../screenplay-prepare-pending.js';

export const FRAME_GENERATION_DRAFT_BYTES=3145728;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export const emptyFrameGenerationForm=():FrameGenerationForm=>({mode:null,aspectRatio:'',width:'',height:'',sceneSlot:'',instructions:''});
export const FrameGenerationScopeSchema=z.strictObject({tenantId:Key,userId:Key,projectId:Key});
const Fields={scope:FrameGenerationScopeSchema,head:WorkbenchStateSchema,context:ShotFrameContextSchema,catalog:ModeCapabilityCatalogSchema.nullable(),form:FrameGenerationFormSchema};
const Draft=z.discriminatedUnion('schema',[
  z.strictObject({schema:z.literal('camery.frame-generation-draft/local-v1'),...Fields}),
  z.strictObject({schema:z.literal('camery.frame-generation-draft/local-v2'),...Fields,copySource:WorkbenchDraftCopySourceSchema})
]).refine(value=>{
  const s=value.context.source,c=value.context,b=value.head;
  return value.scope.projectId===b.projectKey&&c.projectKey===b.projectKey&&s.projectId===b.projectId&&s.snapshotRevision===b.snapshotRevision&&s.writeVersion===b.writeVersion&&b.schemaVersion==='0.9.0-draft'&&(value.catalog===null||value.catalog.projectKey===b.projectKey)&&shotFrameContextMatches({expectedProjectId:s.projectId,expectedSnapshotRevision:s.snapshotRevision,expectedWriteVersion:s.writeVersion,shot:{id:c.shot.id,version:c.shot.version},style:c.styleRoot?{id:c.styleRoot.id,version:c.styleRoot.version}:null,props:c.propRoots.map(({id,version})=>({id,version}))},c);
});
export type FrameGenerationDraft=z.infer<typeof Draft>;
export type FrameGenerationSource=Pick<FrameGenerationDraft,'head'|'context'>;
export const frameModeKey=(pin:NonNullable<FrameGenerationForm['mode']>)=>JSON.stringify([pin.id,pin.version,pin.digest]);
const captures=new WeakMap<FrameGenerationDraft,{total:number;form:number}>();
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).byteLength;
function boundary(problem:unknown):never{if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
/** Local author intent only. No workflow, connection URL, preparation/submit key or execution state is accepted. */
export function captureFrameGenerationDraft(input:unknown):FrameGenerationDraft{
  try{if(input!==null&&typeof input==='object'&&captures.has(input as FrameGenerationDraft))return input as FrameGenerationDraft;const value=Draft.parse(snapshotJson(input,FRAME_GENERATION_DRAFT_BYTES,65536));snapshotJson(value.head,32768,128);snapshotJson(value.context,SHOT_FRAME_CONTEXT_BYTES,65536);if(value.catalog)snapshotJson(value.catalog,983040,65536);freezeScreenplayPreparation(value);captures.set(value,{total:bytes(value),form:bytes(value.form)});return value;}catch(problem){return boundary(problem);}
}
/** Preserve an exportable whole draft while editing; immutable source and catalog do not need per-key copies. */
export function replaceFrameGenerationForm(input:FrameGenerationDraft,next:FrameGenerationForm):FrameGenerationDraft{
  try{const value=captureFrameGenerationDraft(input),form=FrameGenerationFormSchema.parse(snapshotJson(next,FRAME_GENERATION_DRAFT_BYTES,65536)),prior=captures.get(value)!,formBytes=bytes(form),total=prior.total-prior.form+formBytes;if(total>FRAME_GENERATION_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');freezeScreenplayPreparation(form);const draft=Object.freeze({...value,form});captures.set(draft,{total,form:formBytes});return draft;}catch(problem){return boundary(problem);}
}
export async function assertFrameGenerationSource(value:FrameGenerationDraft){const {digest,...body}=value.context;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');}
export async function readFrameGenerationDraft(bytes:Uint8Array){
  if(bytes.byteLength>FRAME_GENERATION_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureFrameGenerationDraft(input);await assertFrameGenerationSource(value);return value;
}
export function exportFrameGenerationDraft(input:FrameGenerationDraft){const value=captureFrameGenerationDraft(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`frame-generation-${value.context.shot.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
