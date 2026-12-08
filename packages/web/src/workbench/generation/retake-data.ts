import {z} from 'zod';
import {WorkbenchDraftSchema} from '@camery/ir/workbench-draft';
import {WorkbenchGenerationLinkSchema} from '@camery/ir/workbench-generation-link';
import {WorkbenchDraftHashSchema} from '@camery/ir/workbench-author-types';
import {shotFramePromptMatches} from '@camery/ir/shot-frame-prompt';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {GenerationArchive,GenerationMediaManifest} from '@camery/ir/generation-media';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError,type ApiClient} from '../../api.js';
import {captureSavedDraft} from '../saved-draft.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {GenerationComparisonObservationSchema,checkGenerationComparisonObservation} from './comparison-data.js';

export const GENERATION_RETAKE_BYTES=5242880;
const Source=z.strictObject({observation:GenerationComparisonObservationSchema,link:WorkbenchGenerationLinkSchema,original:WorkbenchDraftSchema});
export type GenerationRetakeSource=z.infer<typeof Source>;
const Body=z.strictObject({schema:z.literal('camery.image-retake/local-v1'),source:Source,adjustment:z.string().min(1).max(2000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0')),meaning:z.literal('author_retake_copy_handoff_only')});
const Preparation=Body.extend({digest:WorkbenchDraftHashSchema});
export type GenerationRetakePreparation=z.infer<typeof Preparation>;

/** Original raw form is read, not reconstructed from a compiled prompt or a newer draft revision. */
export async function captureGenerationRetakeSource(input:unknown):Promise<GenerationRetakeSource>{
  try{
    const source=Source.parse(snapshotJson(input,GENERATION_RETAKE_BYTES,262144)),observation=await checkGenerationComparisonObservation(source.observation),{archive,task,review}=observation,{link}=source,c=link.command,p=task.preparation.command;
    if(review.state!=='reviewed'||review.review.command.decision!=='retake'||!task.archive.complete)throw new ApiError('CONFLICT');
    const original=await captureSavedDraft(source.original,archive.scope,c.draftId);
    if(original.kind!=='generation'||!jsonEqual(link.ownerScope,archive.scope)||!jsonEqual(link.target,archive.target)||!jsonEqual(original.target,link.target)||c.linkId!==p.linkId||c.draftId!==p.draftId||c.expectedDraftRevision!==p.draftRevision||link.commandDigest!==p.linkCommandDigest||c.compiledDigest!==p.compiledDigest||original.draftRevision!==c.expectedDraftRevision||original.bodyDigest!==c.bodyDigest||c.prepareKey!==task.preparation.prepareKey||c.submitKey!==task.submitKey)throw new ApiError('CONFLICT');
    const q=c.query,f=original.body.form,b=original.base;
    const pinKey=(pin:{id:string;version:number})=>pin.id+'/'+pin.version,expectedPins=new Set([...link.compiled.source.readSet,original.contextRef.rendition].map(pinKey));
    if(b.packageId!==link.compiled.source.packageId||expectedPins.size!==original.baseRevisions.length||original.baseRevisions.some(pin=>!expectedPins.has(pinKey(pin))))throw new ApiError('BAD_RESPONSE');
    if(!shotFramePromptMatches(q,link.compiled)||!jsonEqual(q.shot,archive.shot)||q.contextDigest!==archive.contextDigest||!jsonEqual(q.resolution,archive.expectedResolution)||!jsonEqual(q.mode,task.preparation.command.connection.mode)||b.projectId!==q.expectedProjectId||b.snapshotRevision!==q.expectedSnapshotRevision||b.writeVersion!==q.expectedWriteVersion||b.projectionDigest!==q.contextDigest||!jsonEqual(original.body.source,{shot:q.shot,style:q.style,props:q.props})||!jsonEqual(f.mode,q.mode)||f.aspectRatio!==q.aspectRatio||!/^[1-9][0-9]*$(?![\s\S])/.test(f.width)||!/^[1-9][0-9]*$(?![\s\S])/.test(f.height)||Number(f.width)!==q.resolution.width||Number(f.height)!==q.resolution.height||(f.sceneSlot||null)!==q.sceneSlot||f.instructions!==q.instructions)throw new ApiError('BAD_RESPONSE');
    const {digest,...compiledBody}=link.compiled;
    if(digest!==await screenplayPreparationHash(compiledBody)||link.compiled.requestDigest!==await screenplayPreparationHash(q)||link.commandDigest!==await screenplayPreparationHash({operation:'frame_generation_link',scope:{ownerScope:link.ownerScope,target:link.target},command:c}))throw new ApiError('BAD_RESPONSE');
    freezeScreenplayPreparation(source);return source;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
export async function captureGenerationRetake(input:unknown):Promise<GenerationRetakePreparation>{
  try{const value=Preparation.parse(snapshotJson(input,GENERATION_RETAKE_BYTES,262144)),{digest,...body}=value;await captureGenerationRetakeSource(value.source);if(digest!==await screenplayPreparationHash(body))throw new ApiError('BAD_RESPONSE');freezeScreenplayPreparation(value);return value;}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
export async function prepareGenerationRetake(source:GenerationRetakeSource,adjustment:string){try{const body=Body.parse(snapshotJson({schema:'camery.image-retake/local-v1',source,adjustment,meaning:'author_retake_copy_handoff_only'},GENERATION_RETAKE_BYTES-128,262144));return await captureGenerationRetake({...body,digest:await screenplayPreparationHash(body)});}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}}

/** Read only existing owner-scoped records. No provider, file publication, save, queue or key allocation. */
export async function readGenerationRetakeSource(client:ApiClient,archive:GenerationArchive,manifest:GenerationMediaManifest,signal:AbortSignal):Promise<GenerationRetakeSource>{
  const scope=archive.scope,identity={tenantId:scope.tenantId,userId:scope.authorId};signal.throwIfAborted();
  const page=await client.readGenerationCandidates(scope.projectId,archive.generationId,identity,signal);signal.throwIfAborted();
  if(!page.complete||page.manifest?.digest!==manifest.digest||!page.candidates.some(value=>jsonEqual(value,archive))||page.reviews===undefined)throw new ApiError('CONFLICT');
  const task=await client.readGenerationTaskSnapshot(scope.projectId,{generationId:archive.generationId},identity,signal);signal.throwIfAborted();
  const review=await client.readGenerationCandidateReview(scope.projectId,{generationId:archive.generationId,candidateId:archive.candidateId,archiveDigest:archive.digest},identity,signal);signal.throwIfAborted();
  if(review.state!=='reviewed'||review.review.command.decision!=='retake')throw new ApiError('CONFLICT');
  const preparation=task.preparation.command,linked=await client.readWorkbenchGenerationLink(scope.projectId,{draftId:preparation.draftId,draftRevision:preparation.draftRevision},identity,signal);signal.throwIfAborted();if(linked.state!=='registered')throw new ApiError('NOT_FOUND');
  const original=await client.readWorkbenchDraft(scope.projectId,preparation.draftId,identity,signal);signal.throwIfAborted();
  return captureGenerationRetakeSource({observation:{archive,manifest,task,review:{state:'reviewed',review:review.review},readAt:new Date().toISOString()},link:linked.link,original});
}
export async function readGenerationRetake(file:File){if(file.size>GENERATION_RETAKE_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>GENERATION_RETAKE_BYTES)throw new ApiError('INPUT_LIMIT');let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureGenerationRetake(value);}
export function exportGenerationRetake(value:GenerationRetakePreparation){const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='image-retake-'+value.source.observation.archive.candidateId+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
