import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {VoiceCastingReceiptSchema} from '@camery/ir/voice-casting';
import {VoiceCastingLaunchReceiptSchema} from '@camery/ir/voice-casting-launch';
import {VoiceCastingProgressSchema} from '@camery/ir/voice-casting-progress';
import {VoiceCastingSelectionCommandSchema} from '@camery/ir/voice-casting-selection';
import {WorkbenchCandidateDetailSchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {ApiError} from './api.js';
import {captureVoiceCastingPending,captureVoiceCastingPreparationReceipt,captureVoiceCastingLaunchReceipt,type VoiceCastingPending} from './voice-casting-pending.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const VOICE_SELECTION_PENDING_BYTES=9_437_184,VOICE_SELECTION_PENDING_FILE_BYTES=10_485_760;
const Source=z.strictObject({origin:z.unknown(),preparation:VoiceCastingReceiptSchema,launch:VoiceCastingLaunchReceiptSchema,progress:VoiceCastingProgressSchema});
const Pending=Source.extend({schema:z.literal('camery.voice-casting-selection-pending/local-v1'),command:VoiceCastingSelectionCommandSchema});
export type VoiceCastingSelectionSource=Omit<z.infer<typeof Source>,'origin'>&{origin:VoiceCastingPending};
export type VoiceCastingSelectionPending=VoiceCastingSelectionSource&{schema:'camery.voice-casting-selection-pending/local-v1';command:z.infer<typeof VoiceCastingSelectionCommandSchema>};
export type VoiceCastingSelectionOffer=VoiceCastingSelectionSource&{candidateId:string};
function capture<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{try{return schema.parse(snapshotJson(input,VOICE_SELECTION_PENDING_BYTES,8192));}catch(problem){throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}}
async function hash(value:unknown){try{return await screenplayPreparationHash(value);}catch{throw new ApiError('HASH_FAILED');}}
/** Full content binding. A file containing this evidence still establishes intent only, never an actual HTTP ACK. */
export async function captureVoiceCastingSelectionSource(input:unknown):Promise<VoiceCastingSelectionSource>{
  const raw=capture(Source,input),origin=await captureVoiceCastingPending(raw.origin),preparation=await captureVoiceCastingPreparationReceipt(raw.preparation,origin),launch=await captureVoiceCastingLaunchReceipt(raw.launch,origin.launch?origin:await captureVoiceCastingPending({...origin,launch:{command:raw.launch.command,preparation}})),progress=raw.progress,p=preparation.preparation,{digest,...body}=progress;
  if(preparation.recordDigest!==launch.reference.recordDigest||p.digest!==launch.reference.preparationDigest||origin.launch&&await hash(preparation)!==await hash(origin.launch.preparation)||await hash(progress.reference)!==await hash(launch.reference)||progress.task.id!==launch.task.id||progress.candidates.length!==p.candidates.length||progress.candidates.some((row,index)=>row.id!==p.candidates[index]!.id||row.index!==index||row.seed!==p.candidates[index]!.seed)||progress.references.length!==p.references.length||progress.references.some((row,index)=>row.role!==p.references[index]!.role||row.slot!==p.references[index]!.slot||row.rank!==p.references[index]!.rank)||digest!==await hash(body))throw new ApiError('INVALID_REQUEST');
  const value={origin,preparation,launch,progress};freezeScreenplayPreparation(value);return value;
}
export async function captureVoiceCastingSelectionPending(input:unknown):Promise<VoiceCastingSelectionPending>{
  const raw=capture(Pending,input),source=await captureVoiceCastingSelectionSource({origin:raw.origin,preparation:raw.preparation,launch:raw.launch,progress:raw.progress}),command=raw.command,selected=source.progress.candidates.find(row=>row.id===command.materialization.candidateId),ids=[command.applicationId,command.materialization.assetId,command.lockId],p=source.preparation.preparation;
  if(await hash(command.materialization.reference)!==await hash(source.launch.reference)||command.expectedProjectId!==source.launch.reference.nativeProjectId||command.expectedSnapshotRevision<p.context.source.snapshotRevision||!selected?.archive||selected.steps.archive!=='completed'||selected.archive.specification!=='matched'||selected.archive.reasons.length!==0||command.materialization.archiveDigest!==selected.archive.digest||new Set(ids).size!==ids.length)throw new ApiError('INVALID_REQUEST');
  const value={schema:'camery.voice-casting-selection-pending/local-v1' as const,...source,command};freezeScreenplayPreparation(value);return value;
}
export async function readVoiceCastingSelectionPending(bytes:Uint8Array){if(bytes.byteLength>VOICE_SELECTION_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureVoiceCastingSelectionPending(value);}
export async function exportVoiceCastingSelectionPending(input:VoiceCastingSelectionPending,isCurrent:()=>boolean):Promise<void>{
  const value=await captureVoiceCastingSelectionPending(input),blob=new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'});if(blob.size>VOICE_SELECTION_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');if(!isCurrent())return;
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`voice-selection-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
/** Only actual API responses may become candidate acknowledgements in the workspace. */
export function captureVoiceCastingSelectionCandidate(input:unknown,entry:VoiceCastingSelectionPending):WorkbenchCandidateDetail{
  let value:WorkbenchCandidateDetail;try{value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,8192));}catch{throw new ApiError('BAD_RESPONSE');}
  const command=entry.command,ref=command.materialization.reference,target=entry.preparation.preparation.context.target,ops=value.operations;
  if(!value.managed||value.source.kind!=='manual'||value.projectKey!==ref.projectKey||value.authorId!==ref.authorId||value.authorKey!==ref.subjectId||value.applicationId!==command.applicationId||value.baseRevision!==command.expectedSnapshotRevision||value.baseWriteVersion!==command.expectedWriteVersion||value.scope.kind!=='project'||value.scope.id!==command.expectedProjectId||ops?.length!==3||ops.some(op=>op.selectable)||ops[0]?.kind!=='add'||ops[0]?.collection!=='assets'||ops[0]?.target!==command.materialization.assetId||ops[1]?.kind!=='replace'||ops[1]?.collection!==(target.kind==='root'?'anchors':'anchor_views')||ops[1]?.target!==target.id||ops[2]?.kind!=='lock'||ops[2]?.target!==target.id)throw new ApiError('BAD_RESPONSE');freezeScreenplayPreparation(value);return value;
}
