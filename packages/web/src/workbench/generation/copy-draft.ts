import {z} from 'zod';
import {WorkbenchDraftSchema,WorkbenchDraftPutSchema,type WorkbenchDraft,type WorkbenchDraftPut} from '@camery/ir/workbench-draft';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from '../../api.js';
import {freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {captureSavedDraft,captureDraftSaveCommand,savedDraftOwner} from '../saved-draft.js';
import {FrameGenerationScopeSchema,captureFrameGenerationDraft,assertFrameGenerationSource,emptyFrameGenerationForm,type FrameGenerationDraft} from './draft.js';
import {frameDraftContent} from './saved-draft.js';

export const FRAME_GENERATION_COPY_BYTES=6291456;
type GenerationRecord=Extract<WorkbenchDraft,{kind:'generation'}>;
type GenerationContent=Extract<WorkbenchDraftPut,{kind:'generation'}>;
export type FrameGenerationCopy={schema:'camery.frame-generation-copy/local-v1';scope:FrameGenerationDraft['scope'];original:GenerationRecord;selected:{local:FrameGenerationDraft;content:GenerationContent}|null};
const Copy=z.strictObject({schema:z.literal('camery.frame-generation-copy/local-v1'),scope:FrameGenerationScopeSchema,original:WorkbenchDraftSchema,selected:z.strictObject({local:z.unknown(),content:WorkbenchDraftPutSchema}).nullable()});

/** File declarations preserve intent; only the later explicit server save can prove the then-current native source. */
export async function captureFrameGenerationCopy(input:unknown,scope:FrameGenerationDraft['scope']):Promise<FrameGenerationCopy>{
  try{
    const value=Copy.parse(snapshotJson(input,FRAME_GENERATION_COPY_BYTES,65536));
    if(!jsonEqual(value.scope,scope))throw new ApiError('INVALID_REQUEST');
    const original=await captureSavedDraft(value.original,savedDraftOwner(scope.projectId,scope));
    if(original.kind!=='generation')throw new ApiError('INVALID_REQUEST');
    let selected:FrameGenerationCopy['selected']=null;
    if(value.selected){
      const local=captureFrameGenerationDraft(value.selected.local),content=captureDraftSaveCommand(value.selected.content);
      if(!jsonEqual(local.scope,scope)||local.head.projectId!==original.base.projectId||local.schema!=='camery.frame-generation-draft/local-v1'||local.catalog!==null||!jsonEqual(local.form,emptyFrameGenerationForm())||content.kind!=='generation')throw new ApiError('INVALID_REQUEST');
      await assertFrameGenerationSource(local);
      // Reconstruct only the declared pin contract, never a fabricated rendition body or a live-source claim.
      const expected=frameDraftContent(local,{...content.contextRef.rendition,kind:'video'});
      if(!jsonEqual(expected,content))throw new ApiError('INVALID_REQUEST');
      selected={local,content};
    }
    const result:FrameGenerationCopy={schema:value.schema,scope:value.scope,original,selected};freezeScreenplayPreparation(result);return result;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}

export function acceptFrameGenerationCopy(value:FrameGenerationCopy){
  if(!value.selected)throw new ApiError('INVALID_REQUEST');
  const source=value.original,copySource={draftId:source.draftId,draftRevision:source.draftRevision,bodyDigest:source.bodyDigest};
  const local=captureFrameGenerationDraft({...value.selected.local,schema:'camery.frame-generation-draft/local-v2',copySource,form:source.body.form});
  const content=frameDraftContent(local,{...value.selected.content.contextRef.rendition,kind:'video'});
  return {local,content};
}

export async function readFrameGenerationCopy(bytes:Uint8Array,scope:FrameGenerationDraft['scope']){
  if(bytes.byteLength>FRAME_GENERATION_COPY_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  return captureFrameGenerationCopy(input,scope);
}
export function exportFrameGenerationCopy(value:FrameGenerationCopy){
  const data=snapshotJson(value,FRAME_GENERATION_COPY_BYTES,65536),url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`frame-copy-${value.original.draftId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
