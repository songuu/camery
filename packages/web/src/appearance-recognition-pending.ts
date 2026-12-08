import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {AppearanceRecognitionSourceSchema,APPEARANCE_RECOGNITION_SOURCE_BYTES,type AppearanceRecognitionSource} from '@camery/ir/appearance-recognition';
import {AppearanceRecognitionCatalogSchema,APPEARANCE_RECOGNITION_CATALOG_BYTES,type AppearanceRecognitionCatalog} from '@camery/ir/appearance-recognition-catalog';
import {AppearanceRecognitionStartCommandSchema,AppearanceRecognitionLaunchReceiptSchema,APPEARANCE_RECOGNITION_LAUNCH_BYTES,type AppearanceRecognitionLaunchReceipt} from '@camery/ir/appearance-recognition-run';
import {AppearanceRecognitionProgressSchema,AppearanceRecognitionResultPageSchema,APPEARANCE_RECOGNITION_READ_BYTES,type AppearanceRecognitionProgress,type AppearanceRecognitionResultPage} from '@camery/ir/appearance-recognition-read';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash as hash} from './screenplay-prepare-pending.js';

export const RECOGNITION_PENDING_BYTES=2_228_224,RECOGNITION_PENDING_FILE_BYTES=2_359_296;
const Pending=z.strictObject({schema:z.literal('camery.appearance-recognition-pending/local-v1'),source:z.unknown(),catalog:z.unknown(),command:AppearanceRecognitionStartCommandSchema});
export type AppearanceRecognitionPending={schema:'camery.appearance-recognition-pending/local-v1';source:AppearanceRecognitionSource;catalog:AppearanceRecognitionCatalog;command:z.infer<typeof AppearanceRecognitionStartCommandSchema>};
export interface RecognitionScope{tenantId:string;userId:string;projectId:string}
export interface AppearanceRecognitionOffer{source:AppearanceRecognitionSource;catalog:AppearanceRecognitionCatalog;profileId:string}
export function sameRecognitionScope(source:AppearanceRecognitionSource,scope:RecognitionScope|null):boolean{return !!scope&&source.tenantId===scope.tenantId&&source.subjectId===scope.userId&&source.projectKey===scope.projectId;}
function capture<S extends z.ZodType>(schema:S,input:unknown,bytes:number,code:'INVALID_REQUEST'|'BAD_RESPONSE'='INVALID_REQUEST'):z.infer<S>{
  try{return schema.parse(snapshotJson(input,bytes,65536));}catch(problem){throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':code);}
}
async function digest(value:unknown):Promise<string>{try{return await hash(value);}catch{throw new ApiError('HASH_FAILED');}}
function sameOriginalSource(value:AppearanceRecognitionProgress['source'],source:AppearanceRecognitionSource){
  const context=source.context;
  return value.digest===source.digest&&value.contextDigest===source.contextDigest&&value.projectId===context.projectId&&value.packageId===context.packageId&&value.snapshotRevision===context.snapshotRevision&&value.writeVersion===source.command.expectedWriteVersion&&JSON.stringify(value.episode)===JSON.stringify(context.episode)&&JSON.stringify(value.character)===JSON.stringify({id:context.character.id,version:context.character.version,label:context.character.label});
}

/** Original content only. File hashes establish local integrity, never an accepted run or current authority. */
export async function captureAppearanceRecognitionPending(input:unknown):Promise<AppearanceRecognitionPending>{
  const raw=capture(Pending,input,RECOGNITION_PENDING_BYTES),source=capture(AppearanceRecognitionSourceSchema,raw.source,APPEARANCE_RECOGNITION_SOURCE_BYTES),catalog=capture(AppearanceRecognitionCatalogSchema,raw.catalog,APPEARANCE_RECOGNITION_CATALOG_BYTES),command=raw.command,context=source.context,q=source.command,profile=catalog.profiles.find(row=>row.id===command.profileId),{digest:sourceDigest,...sourceBody}=source,{digest:catalogDigest,...catalogBody}=catalog;
  if(catalog.tenantId!==source.tenantId||catalog.projectKey!==source.projectKey||catalog.subjectId!==source.subjectId||catalog.nativeTenantId!==source.nativeTenantId||catalog.nativeProjectId!==context.projectId||context.projectId!==q.expectedProjectId||context.packageId!==q.expectedPackageId||context.snapshotRevision!==q.expectedSnapshotRevision||context.episode.id!==q.episodeId||context.character.id!==q.characterId||JSON.stringify(context.sceneRange)!==JSON.stringify(q.sceneRange)||JSON.stringify(command.source)!==JSON.stringify(q)||command.expectedSourceDigest!==sourceDigest||!profile||profile.profileDigest!==command.expectedProfileDigest||catalog.canStart&&(!catalog.startsEnabled||catalog.profiles.length===0))throw new ApiError('INVALID_REQUEST');
  if(sourceDigest!==await digest(sourceBody)||source.contextDigest!==await digest(context)||catalogDigest!==await digest(catalogBody))throw new ApiError('INVALID_REQUEST');
  const value={schema:raw.schema,source,catalog,command};freezeScreenplayPreparation(value);return value;
}
export async function readAppearanceRecognitionPending(bytes:Uint8Array):Promise<AppearanceRecognitionPending>{
  if(bytes.byteLength>RECOGNITION_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let raw:unknown;
  try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  return captureAppearanceRecognitionPending(raw);
}
export async function exportAppearanceRecognitionPending(input:AppearanceRecognitionPending):Promise<void>{
  const entry=await captureAppearanceRecognitionPending(input),blob=new Blob([JSON.stringify(entry)],{type:'application/json;charset=utf-8'});if(blob.size>RECOGNITION_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`appearance-recognition-${entry.command.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
/** Apply only to an actual HTTP response. Recovery files deliberately contain no launch ACK. */
export async function captureAppearanceRecognitionLaunch(input:unknown,entry:AppearanceRecognitionPending):Promise<AppearanceRecognitionLaunchReceipt>{
  const value=capture(AppearanceRecognitionLaunchReceiptSchema,input,APPEARANCE_RECOGNITION_LAUNCH_BYTES,'BAD_RESPONSE'),s=entry.source,c=entry.catalog,command=entry.command,profile=c.profiles.find(row=>row.id===command.profileId)!,r=value.reference,{digest:bodyDigest,...body}=value;
  if(value.tenantId!==s.tenantId||value.projectKey!==s.projectKey||value.subjectId!==s.subjectId||value.authorId!==c.authorId||JSON.stringify(value.command)!==JSON.stringify(command)||value.sourceDigest!==s.digest||value.contextDigest!==s.contextDigest||value.profileDigest!==profile.profileDigest||JSON.stringify(value.method)!==JSON.stringify(profile.method)||r.tenantId!==s.tenantId||r.projectKey!==s.projectKey||r.subjectId!==s.subjectId||r.authorId!==c.authorId||r.nativeTenantId!==s.nativeTenantId||r.nativeProjectId!==s.context.projectId||r.runId!==command.runId||value.budget.currency!==profile.reservation.currency||value.budget.reservedTokens!==profile.reservation.tokens||value.budget.reservedCostMicros!==profile.reservation.costMicros)throw new ApiError('BAD_RESPONSE');
  const taskId='appearance-recognition-'+await digest({tenantId:s.tenantId,projectKey:s.projectKey,runId:command.runId}),allocationId='appearance-recognition-'+await digest({tenantId:s.tenantId,taskId,runDigest:r.runDigest});
  if(value.task.id!==taskId||value.budget.allocationId!==allocationId||value.commandDigest!==await digest(command)||bodyDigest!==await digest(body))throw new ApiError('BAD_RESPONSE');
  freezeScreenplayPreparation(value);return value;
}
/** The worker takes this exact reference, not a reconstructed task ID or a local pending file. */
export async function exportAppearanceRecognitionReference(entry:AppearanceRecognitionPending,launch:AppearanceRecognitionLaunchReceipt):Promise<void>{
  const actual=await captureAppearanceRecognitionLaunch(launch,entry),blob=new Blob([JSON.stringify(actual.reference,null,2)],{type:'application/json;charset=utf-8'});if(blob.size>8192)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`appearance-recognition-reference-${actual.reference.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
export async function captureAppearanceRecognitionProgress(input:unknown,entry:AppearanceRecognitionPending,launch:AppearanceRecognitionLaunchReceipt):Promise<AppearanceRecognitionProgress>{
  const value=capture(AppearanceRecognitionProgressSchema,input,APPEARANCE_RECOGNITION_READ_BYTES,'BAD_RESPONSE'),{digest:bodyDigest,...body}=value;
  if(JSON.stringify(value.reference)!==JSON.stringify(launch.reference)||value.task.id!==launch.task.id||!sameOriginalSource(value.source,entry.source)||value.budget.currency!==launch.budget.currency||value.budget.reserved.steps!==launch.budget.reservedSteps||value.budget.reserved.tokens!==launch.budget.reservedTokens||value.budget.reserved.costMicros!==launch.budget.reservedCostMicros||bodyDigest!==await digest(body))throw new ApiError('BAD_RESPONSE');
  freezeScreenplayPreparation(value);return value;
}
export function captureAppearanceRecognitionResult(input:unknown,entry:AppearanceRecognitionPending,progress:AppearanceRecognitionProgress):AppearanceRecognitionResultPage{
  const value=capture(AppearanceRecognitionResultPageSchema,input,APPEARANCE_RECOGNITION_READ_BYTES,'BAD_RESPONSE'),result=progress.result,profile=entry.catalog.profiles.find(row=>row.id===entry.command.profileId)!;
  if(!result||JSON.stringify(value.reference)!==JSON.stringify(progress.reference)||value.generatedDigest!==result.generatedDigest||value.outputDigest!==result.outputDigest||value.model.outputDigest!==result.outputDigest||!sameOriginalSource(value.source,entry.source)||value.model.modelIdentity!==profile.model.modelIdentity||value.model.evidence!==profile.model.evidence||value.section==='observations'&&value.total!==result.observationCount||value.section==='coverage'&&(value.total!==result.sceneCoverageCount||value.total!==entry.source.context.scenes.length))throw new ApiError('BAD_RESPONSE');
  if(value.section==='coverage'&&value.items.some(row=>{const scene=entry.source.context.scenes.find(scene=>scene.id===row.sceneId);return !scene||scene.version!==row.scene.version||scene.label!==row.scene.label||scene.sequence!==row.scene.sequence;}))throw new ApiError('BAD_RESPONSE');
  if(value.section==='observations'&&value.items.some(row=>row.characterId!==entry.source.context.character.id||!entry.source.context.scenes.some(scene=>scene.id===row.sceneId)))throw new ApiError('BAD_RESPONSE');
  if(value.section==='evidence'){
    const block=entry.source.context.blocks.find(block=>block.id===value.block.id),scene=entry.source.context.scenes.find(scene=>scene.id===value.block.scene.id);
    if(!block||!scene||block.sceneId!==scene.id||JSON.stringify(block.source)!==JSON.stringify(value.block.source)||block.speakerId!==value.block.speakerId||block.lineKind!==value.block.lineKind||scene.version!==value.block.scene.version||scene.label!==value.block.scene.label||scene.sequence!==value.block.scene.sequence||block.text.length!==value.total||block.text.slice(value.start,value.end)!==value.text||block.text.slice(value.quote.start,value.quote.end)!==value.quote.quote)throw new ApiError('BAD_RESPONSE');
  }
  freezeScreenplayPreparation(value);return value;
}
