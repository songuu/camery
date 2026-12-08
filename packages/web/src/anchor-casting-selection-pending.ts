import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {AnchorCastingLaunchReceiptSchema} from '@camery/ir/anchor-casting-launch';
import {AnchorCastingProgressSchema} from '@camery/ir/anchor-casting-progress';
import {CastingSelectionCommandSchema} from '@camery/ir/anchor-casting-selection';
import {WorkbenchCandidateDetailSchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {ApiError} from './api.js';
import {captureCastingLaunchPending,captureCastingLaunchReceipt,type CastingLaunchPending} from './anchor-casting-launch-pending.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const CASTING_SELECTION_PENDING_BYTES=4_194_304,CASTING_SELECTION_PENDING_FILE_BYTES=5_242_880;
const Source=z.strictObject({launch:z.unknown(),acceptedLaunch:AnchorCastingLaunchReceiptSchema,progress:AnchorCastingProgressSchema});
const Pending=Source.extend({schema:z.literal('camery.anchor-casting-selection-pending/local-v1'),command:CastingSelectionCommandSchema});
export type CastingSelectionSource={launch:CastingLaunchPending;acceptedLaunch:z.infer<typeof AnchorCastingLaunchReceiptSchema>;progress:z.infer<typeof AnchorCastingProgressSchema>};
export type CastingSelectionPending=CastingSelectionSource&{schema:'camery.anchor-casting-selection-pending/local-v1';command:z.infer<typeof CastingSelectionCommandSchema>};

function capture<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{
  try{return schema.parse(snapshotJson(input,CASTING_SELECTION_PENDING_BYTES,1024));}
  catch(problem){throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
/** Saved evidence binds an original only. Import does not establish any current server or file availability. */
export async function captureCastingSelectionSource(input:unknown):Promise<CastingSelectionSource>{
  const raw=capture(Source,input),launch=await captureCastingLaunchPending(raw.launch),acceptedLaunch=await captureCastingLaunchReceipt(raw.acceptedLaunch,launch.preparation,launch.saved,launch.command),progress=raw.progress,p=launch.saved.preparation,{digest,...body}=progress;
  if(JSON.stringify(progress.reference)!==JSON.stringify(acceptedLaunch.reference)||progress.task.id!==acceptedLaunch.task.id||progress.candidates.length!==p.candidates.length||progress.candidates.some((row,index)=>row.id!==p.candidates[index]!.id||row.index!==index||row.seed!==p.candidates[index]!.seed)||progress.references.length!==p.references.length||progress.references.some((row,index)=>row.slot!==p.references[index]!.slot||row.rank!==p.references[index]!.rank))throw new ApiError('INVALID_REQUEST');
  try{if(digest!==await screenplayPreparationHash(body))throw new ApiError('INVALID_REQUEST');}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('HASH_FAILED');}
  const value={launch,acceptedLaunch,progress};freezeScreenplayPreparation(value);return value;
}
export async function captureCastingSelectionPending(input:unknown):Promise<CastingSelectionPending>{
  const raw=capture(Pending,input),source=await captureCastingSelectionSource({launch:raw.launch,acceptedLaunch:raw.acceptedLaunch,progress:raw.progress}),command=raw.command,ref=source.acceptedLaunch.reference,p=source.launch.saved.preparation,selected=source.progress.candidates.find(row=>row.id===command.materialization.candidateId);
  const identities=[command.materialization.assetId,command.lockId,command.applicationId,...(command.appearanceReferenceId?[command.appearanceReferenceId]:[])];
  if(JSON.stringify(command.materialization.reference)!==JSON.stringify(ref)||command.expectedProjectId!==ref.nativeProjectId||!selected?.archive||selected.steps.archive!=='completed'||selected.archive.specification!=='matched'||command.materialization.archiveDigest!==selected.archive.digest||new Set(identities).size!==identities.length||!p.candidates.some(row=>row.id===selected.id)||!!p.source.appearance!==(command.appearanceReferenceId!==undefined))throw new ApiError('INVALID_REQUEST');
  const value={schema:'camery.anchor-casting-selection-pending/local-v1' as const,...source,command};freezeScreenplayPreparation(value);return value;
}
export async function readCastingSelectionPending(bytes:Uint8Array):Promise<CastingSelectionPending>{
  if(bytes.byteLength>CASTING_SELECTION_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let raw:unknown;
  try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  return captureCastingSelectionPending(raw);
}
export async function exportCastingSelectionPending(input:CastingSelectionPending):Promise<void>{
  const value=await captureCastingSelectionPending(input),blob=new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'});if(blob.size>CASTING_SELECTION_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`anchor-casting-selection-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
/** No local file may manufacture an ACK: this is used only on an actual API response. */
export function captureCastingSelectionCandidate(input:unknown,entry:CastingSelectionPending):WorkbenchCandidateDetail{
  let value:WorkbenchCandidateDetail;try{value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,2048));}catch{throw new ApiError('BAD_RESPONSE');}
  const c=entry.command,ref=c.materialization.reference;
  if(!value.managed||value.source.kind!=='manual'||value.projectKey!==ref.projectKey||value.authorId!==ref.authorId||value.authorKey!==ref.subjectId||value.applicationId!==c.applicationId||value.baseRevision!==c.expectedSnapshotRevision||value.baseWriteVersion!==c.expectedWriteVersion||value.scope.kind!=='project'||value.scope.id!==c.expectedProjectId||!value.operations||value.operations.length!==(c.appearanceReferenceId?5:3)||value.operations.some(op=>op.selectable))throw new ApiError('BAD_RESPONSE');
  if(c.appearanceReferenceId){const image=value.operations[3],appearance=value.operations[4];if(image?.kind!=='add'||image.collection!=='asset_references'||image.target!==c.appearanceReferenceId||appearance?.kind!=='replace'||appearance.collection!=='appearances'||appearance.target!==entry.launch.saved.preparation.source.appearance?.id)throw new ApiError('BAD_RESPONSE');}
  freezeScreenplayPreparation(value);return value;
}
