import {z} from 'zod';
import {ShotFramePromptQuerySchema,ShotFramePromptResultSchema,shotFramePromptMatches,SHOT_FRAME_PROMPT_RESULT_BYTES,SHOT_FRAME_PROMPT_QUERY_BYTES,type ShotFramePromptResult} from '@camery/ir/shot-frame-prompt';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from '../../api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from '../../screenplay-prepare-pending.js';
import {assertFrameGenerationSource,captureFrameGenerationDraft,frameModeKey,type FrameGenerationDraft,FRAME_GENERATION_DRAFT_BYTES} from './draft.js';

export const FRAME_COMPILED_PROMPT_BYTES=FRAME_GENERATION_DRAFT_BYTES+SHOT_FRAME_PROMPT_RESULT_BYTES+8192;
const CompiledFile=z.strictObject({schema:z.literal('camery.frame-compiled-prompt/local-v1'),draft:z.unknown(),result:z.unknown()});
/** Retain the existing exported envelope; an imported compilation is local evidence of intent, never a prepare receipt. */
export async function readFrameCompiledPrompt(bytes:Uint8Array){
  if(bytes.byteLength>FRAME_COMPILED_PROMPT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;
  try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  let draft:FrameGenerationDraft,value:ShotFramePromptResult;
  try{const file=CompiledFile.parse(snapshotJson(input,FRAME_COMPILED_PROMPT_BYTES,65536));draft=captureFrameGenerationDraft(file.draft);value=captureFrameCompiledPrompt(file.result,draft);}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
  await assertFrameGenerationSource(draft);const {digest,...body}=value;let actual:string,request:string;
  try{actual=await screenplayPreparationHash(body);request=await screenplayPreparationHash(value.query);}catch{throw new ApiError('HASH_FAILED');}
  if(actual!==digest||request!==value.requestDigest)throw new ApiError('INVALID_REQUEST');return {draft,value};
}
export function frameCompiledSourceMatches(original:FrameGenerationDraft,current:FrameGenerationDraft){return jsonEqual(original.scope,current.scope)&&jsonEqual(original.head,current.head)&&jsonEqual(original.context,current.context)&&jsonEqual(original.schema==='camery.frame-generation-draft/local-v2'?original.copySource:null,current.schema==='camery.frame-generation-draft/local-v2'?current.copySource:null);}

/** Only explicit complete parameters become a read-only compile query; raw text is not coerced or silently adapted. */
export function framePromptQuery(draft:FrameGenerationDraft){
  const c=draft.context,s=c.source,f=draft.form;
  if(!draft.catalog?.available||!draft.catalog.deploymentDigest||!f.mode||!/^[1-9][0-9]*$(?![\s\S])/.test(f.width)||!/^[1-9][0-9]*$(?![\s\S])/.test(f.height))throw new ApiError('INVALID_REQUEST');
  const mode=f.mode;if(!draft.catalog.entries.some(row=>frameModeKey(row.mode.pin)===frameModeKey(mode)))throw new ApiError('INVALID_REQUEST');
  const result=ShotFramePromptQuerySchema.safeParse({expectedProjectId:s.projectId,expectedSnapshotRevision:s.snapshotRevision,expectedWriteVersion:s.writeVersion,shot:{id:c.shot.id,version:c.shot.version},style:c.styleRoot?{id:c.styleRoot.id,version:c.styleRoot.version}:null,props:c.propRoots.map(({id,version})=>({id,version})),contextDigest:c.digest,expectedModeCatalogDigest:draft.catalog.deploymentDigest,mode:f.mode,aspectRatio:f.aspectRatio,resolution:{width:Number(f.width),height:Number(f.height)},sceneSlot:f.sceneSlot===''?null:f.sceneSlot,instructions:f.instructions});
  if(!result.success||c.imageInputs.length===0&&result.data.sceneSlot!==null||c.imageInputs.length>0&&result.data.sceneSlot===null)throw new ApiError('INVALID_REQUEST');
  try{return ShotFramePromptQuerySchema.parse(snapshotJson(result.data,SHOT_FRAME_PROMPT_QUERY_BYTES,65536));}catch{throw new ApiError('INPUT_LIMIT');}
}
export function captureFrameCompiledPrompt(input:unknown,draft:FrameGenerationDraft){
  try{const value=ShotFramePromptResultSchema.parse(snapshotJson(input,SHOT_FRAME_PROMPT_RESULT_BYTES,65536));if(!shotFramePromptMatches(framePromptQuery(draft),value,draft.context))throw new Error('Complete original frame compilation binding');freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('BAD_RESPONSE');}
}
export function framePromptCurrent(value:ShotFramePromptResult,draft:FrameGenerationDraft){try{return jsonEqual(value.query,framePromptQuery(draft));}catch{return false;}}
export function exportFrameCompiledPrompt(draftInput:FrameGenerationDraft,valueInput:ShotFramePromptResult){
  const draft=captureFrameGenerationDraft(draftInput),value=captureFrameCompiledPrompt(valueInput,draft),data=snapshotJson({schema:'camery.frame-compiled-prompt/local-v1',draft,result:value},FRAME_COMPILED_PROMPT_BYTES,65536),url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`frame-prompt-${draft.context.shot.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
