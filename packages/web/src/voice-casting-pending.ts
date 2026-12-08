import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {VoiceAuditionContextCommandSchema,VoiceAuditionContextSchema,voiceAuditionContextMatches} from '@camery/ir/voice-audition-context';
import {VoiceCastingCommandSchema,VoiceCastingReceiptSchema,voiceCastingPreparationMatches,VOICE_CASTING_RECEIPT_BYTES,type VoiceCastingReceipt} from '@camery/ir/voice-casting';
import {VoiceCastingCatalogSchema,type VoiceCastingCatalog,type VoiceCastingProfileEntry} from '@camery/ir/voice-casting-catalog';
import {VoiceCastingLaunchCommandSchema,VoiceCastingLaunchReceiptSchema,VOICE_CASTING_LAUNCH_BYTES,type VoiceCastingLaunchReceipt} from '@camery/ir/voice-casting-launch';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const VOICE_CASTING_SOURCE_BYTES=1_572_864;
export const VOICE_CASTING_PENDING_BYTES=6_291_456;
export const VOICE_CASTING_PENDING_FILE_BYTES=7_340_032;
const fields=VoiceCastingCatalogSchema.shape;
export const VoiceCastingScopeSchema=z.strictObject({tenantId:fields.tenantId,userId:fields.subjectId,projectId:fields.projectKey});
export type VoiceCastingScope=z.infer<typeof VoiceCastingScopeSchema>;
const Source=z.strictObject({scope:VoiceCastingScopeSchema,command:VoiceAuditionContextCommandSchema,context:VoiceAuditionContextSchema})
  .refine(value=>value.context.projectKey===value.scope.projectId&&voiceAuditionContextMatches(value.command,value.context),{message:'Voice source command and complete context must agree'});
export type VoiceCastingSource=z.infer<typeof Source>;
export type VoiceCastingSourceOffer=Pick<VoiceCastingSource,'command'|'context'>;
const Choice=z.strictObject({catalog:VoiceCastingCatalogSchema,profileId:fields.profiles.element.shape.id})
  .refine(value=>value.catalog.profiles.some(profile=>profile.id===value.profileId),{message:'Selected voice profile must be present in the complete installed catalog'});
export type VoiceCastingChoice=z.infer<typeof Choice>;
const Pending=z.strictObject({schema:z.literal('camery.voice-casting-pending/local-v1'),source:Source,choice:Choice,command:VoiceCastingCommandSchema,
  launch:z.strictObject({command:VoiceCastingLaunchCommandSchema,preparation:VoiceCastingReceiptSchema}).optional()
});
export type VoiceCastingPending=z.infer<typeof Pending>;
function invalid(code='INVALID_REQUEST'):never{throw new ApiError(code);}
function parse<Schema extends z.ZodType>(schema:Schema,input:unknown,bytes:number):z.infer<Schema>{
  try{return schema.parse(snapshotJson(input,bytes,8192));}catch(problem){throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
async function hash(input:unknown):Promise<string>{try{return await screenplayPreparationHash(input);}catch{throw new ApiError('HASH_FAILED');}}
export function sameVoiceCastingScope(a:VoiceCastingScope,b:VoiceCastingScope|null):boolean{return !!b&&a.tenantId===b.tenantId&&a.userId===b.userId&&a.projectId===b.projectId;}
export function captureVoiceCastingSource(input:unknown):VoiceCastingSource{const value=parse(Source,input,VOICE_CASTING_SOURCE_BYTES);freezeScreenplayPreparation(value);return value;}
export async function captureVoiceCastingChoice(input:unknown,source:VoiceCastingSource):Promise<VoiceCastingChoice>{
  const value=parse(Choice,input,1_056_768),catalog=value.catalog,{digest,...body}=catalog;
  if(catalog.tenantId!==source.scope.tenantId||catalog.subjectId!==source.scope.userId||catalog.projectKey!==source.scope.projectId||catalog.nativeProjectId!==source.command.expectedProjectId||digest!==await hash(body))invalid();freezeScreenplayPreparation(value);return value;
}
export function voiceCastingSelectedProfile(choice:VoiceCastingChoice):VoiceCastingProfileEntry{const profile=choice.catalog.profiles.find(value=>value.id===choice.profileId);if(!profile)invalid();return profile;}
export function sameVoiceCastingProfile(choice:VoiceCastingChoice,current:VoiceCastingCatalog):boolean{
  const before=voiceCastingSelectedProfile(choice),after=current.profiles.find(value=>value.id===choice.profileId),saved=choice.catalog;
  return !!after&&current.tenantId===saved.tenantId&&current.subjectId===saved.subjectId&&current.projectKey===saved.projectKey&&current.nativeTenantId===saved.nativeTenantId&&current.nativeProjectId===saved.nativeProjectId&&current.authorId===saved.authorId&&after.configurationDigest===before.configurationDigest&&after.workflowDigest===before.workflowDigest&&after.mode.id===before.mode.id&&after.mode.version===before.mode.version&&after.mode.digest===before.mode.digest;
}
export async function captureVoiceCastingPending(input:unknown):Promise<VoiceCastingPending>{
  const value=parse(Pending,input,VOICE_CASTING_PENDING_BYTES),source=captureVoiceCastingSource(value.source),choice=await captureVoiceCastingChoice(value.choice,source),profile=voiceCastingSelectedProfile(choice),command=value.command;
  if(await hash(command.source)!==await hash(source.command)||command.profileId!==profile.id||command.expectedProfileDigest!==profile.configurationDigest||await hash(command.mode)!==await hash(profile.mode)||await hash(command.audio)!==await hash(profile.audio))invalid();
  const root=source.context.voiceRoot,spec=root.production;if(spec?.kind!=='voice')invalid();
  if(command.useRootAudio!==(profile.rootAudio==='required')||command.useRootAudio&&!root.asset||source.context.voiceView&&!profile.supportsView||source.context.instructions.emotion&&!profile.supportsEmotion||(spec.source.kind==='cloned')!==(profile.cloneAudio==='required')||source.context.pronunciation.matches.length>0&&profile.pronunciation==='unavailable'||command.seeds.some(seed=>profile.seed==='unavailable'?seed!==null:seed===null))invalid();
  if(value.launch){
    const receipt=await captureVoiceCastingPreparationReceipt(value.launch.preparation,value),launch=value.launch.command;
    if(launch.preparationId!==command.preparationId||launch.expectedRecordDigest!==receipt.recordDigest||launch.expectedPreparationDigest!==receipt.preparation.digest||launch.launchId===command.preparationId||command.candidateIds.includes(launch.launchId))invalid();
  }
  freezeScreenplayPreparation(value);return value;
}

/** Content binding only. An accepted receipt still has to come from the actual owned HTTP read/write. */
export async function captureVoiceCastingPreparationReceipt(input:unknown,entry:VoiceCastingPending):Promise<VoiceCastingReceipt>{
  let value:VoiceCastingReceipt;try{value=VoiceCastingReceiptSchema.parse(snapshotJson(input,VOICE_CASTING_RECEIPT_BYTES,8192));}catch{invalid('BAD_RESPONSE');}
  const plan=value.preparation,scope=entry.source.scope,catalog=entry.choice.catalog,profile=voiceCastingSelectedProfile(entry.choice),{digest,...body}=plan;
  if(plan.tenantId!==scope.tenantId||plan.projectKey!==scope.projectId||plan.subjectId!==scope.userId||plan.authorId!==catalog.authorId||plan.source.nativeTenantId!==catalog.nativeTenantId||plan.profile.configurationDigest!==profile.configurationDigest||plan.profile.workflowDigest!==profile.workflowDigest||!voiceCastingPreparationMatches(entry.command,plan))invalid('BAD_RESPONSE');
  if(plan.commandDigest!==await hash(entry.command)||digest!==await hash(body)||plan.source.contextDigest!==await hash(plan.context)||plan.source.contextDigest!==await hash(entry.source.context)||plan.references.some(reference=>reference.slot!==profile.referenceSlots[reference.role]))invalid('BAD_RESPONSE');
  const cost=profile.costPerCandidate,expectedCost={...cost,totalMicros:cost.status==='estimated'&&cost.unitMicros!==null?(BigInt(cost.unitMicros)*BigInt(entry.command.candidateIds.length)).toString():cost.totalMicros};
  if(await hash(plan.cost)!==await hash(expectedCost))invalid('BAD_RESPONSE');freezeScreenplayPreparation(value);return value;
}
export async function captureVoiceCastingLaunchReceipt(input:unknown,entry:VoiceCastingPending):Promise<VoiceCastingLaunchReceipt>{
  if(!entry.launch)invalid('BAD_RESPONSE');let value:VoiceCastingLaunchReceipt;
  try{value=VoiceCastingLaunchReceiptSchema.parse(snapshotJson(input,VOICE_CASTING_LAUNCH_BYTES,8192));}catch{invalid('BAD_RESPONSE');}
  const {digest,...body}=value,scope=entry.source.scope,ref=value.reference,command=entry.launch.command,catalog=entry.choice.catalog;
  const taskId='voice-casting-'+await hash({tenantId:scope.tenantId,projectKey:scope.projectId,preparationId:entry.command.preparationId}),allocationId='voice-casting-'+await hash({tenantId:scope.tenantId,taskId,recordDigest:command.expectedRecordDigest});
  if(value.tenantId!==scope.tenantId||value.projectKey!==scope.projectId||value.subjectId!==scope.userId||value.authorId!==catalog.authorId||ref.tenantId!==scope.tenantId||ref.projectKey!==scope.projectId||ref.subjectId!==scope.userId||ref.authorId!==catalog.authorId||ref.nativeTenantId!==catalog.nativeTenantId||ref.nativeProjectId!==catalog.nativeProjectId||ref.launchId!==command.launchId||ref.preparationId!==entry.command.preparationId||ref.recordDigest!==command.expectedRecordDigest||ref.preparationDigest!==command.expectedPreparationDigest||value.task.id!==taskId||value.budget.allocationId!==allocationId||await hash(value.command)!==await hash(command)||value.commandDigest!==await hash(command)||digest!==await hash(body))invalid('BAD_RESPONSE');
  const cost=entry.launch.preparation.preparation.cost;if(cost.status!=='estimated'||cost.currency!==value.budget.currency||cost.totalMicros!==value.budget.reservedMicros||value.budget.maxSteps!==entry.command.candidateIds.length)invalid('BAD_RESPONSE');freezeScreenplayPreparation(value);return value;
}
export async function readVoiceCastingPending(bytes:Uint8Array):Promise<VoiceCastingPending>{
  if(bytes.byteLength>VOICE_CASTING_PENDING_FILE_BYTES)invalid('INPUT_LIMIT');let input:unknown;
  try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{invalid();}return captureVoiceCastingPending(input);
}
export async function exportVoiceCastingPending(input:VoiceCastingPending,isCurrent:()=>boolean):Promise<void>{
  const entry=await captureVoiceCastingPending(input),blob=new Blob([JSON.stringify(entry)],{type:'application/json;charset=utf-8'});if(blob.size>VOICE_CASTING_PENDING_FILE_BYTES)invalid('INPUT_LIMIT');
  if(!isCurrent())return;const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`voice-casting-${entry.command.preparationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
