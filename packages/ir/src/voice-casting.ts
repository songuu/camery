import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {AnchorAssetSchema} from './anchors.js';
import {VoiceAuditionContextCommandSchema,VoiceAuditionContextSchema,voiceAuditionContextMatches} from './voice-audition-context.js';

export const VOICE_CASTING_COMMAND_BYTES=524_288;
export const VOICE_CASTING_PLAN_BYTES=2_097_152;
export const VOICE_CASTING_RECEIPT_BYTES=VOICE_CASTING_PLAN_BYTES+8192;
const Slug=z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$(?![\s\S])/);
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Text=(maximum:number)=>z.string().max(maximum).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const Micros=z.string().regex(/^(0|[1-9][0-9]{0,127})$(?![\s\S])/);
export const VoiceCastingModePinSchema=z.strictObject({id:Slug,version:z.string().regex(/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$(?![\s\S])/),digest:Hash});
export const VoiceCastingAudioSpecSchema=z.strictObject({format:z.literal('wav-pcm16'),sampleRate:z.int().min(8000).max(192000),channels:z.int().min(1).max(2),maximumSeconds:z.int().min(1).max(300)});
export const VoiceCastingCostSchema=z.strictObject({status:z.enum(['estimated','unknown']),currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/).nullable(),unitMicros:Micros.nullable(),totalMicros:Micros.nullable(),source:Text(1000),verification:z.enum(['unverified','documented','locally_verified']),reason:Text(128).nullable()});
export const VoiceCastingCommandSchema=z.strictObject({preparationId:StableId,source:VoiceAuditionContextCommandSchema,profileId:Slug,expectedProfileDigest:Hash,mode:VoiceCastingModePinSchema,
  candidateIds:z.array(StableId).min(1).max(8),seeds:z.array(z.int().nonnegative().max(4_294_967_295).nullable()).min(1).max(8),useRootAudio:z.boolean(),audio:VoiceCastingAudioSpecSchema,notes:Text(4000),
  budgetCap:z.strictObject({currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),maximumMicros:Micros})
}).superRefine((value,context)=>{
  if(value.candidateIds.length!==value.seeds.length||new Set(value.candidateIds).size!==value.candidateIds.length||value.candidateIds.includes(value.preparationId))context.addIssue({code:'custom',message:'Each distinct voice candidate requires one seed declaration'});
  const seeds=value.seeds.filter(seed=>seed!==null);if(new Set(seeds).size!==seeds.length)context.addIssue({code:'custom',message:'Declared seeds must be distinct; unsupported seeds remain null'});
  if(value.source.target.kind==='view'&&!value.useRootAudio)context.addIssue({code:'custom',message:'Derived voice candidates require their root identity audio'});
  if(new TextEncoder().encode(JSON.stringify(value)).byteLength>VOICE_CASTING_COMMAND_BYTES)context.addIssue({code:'custom',message:'Complete voice casting command exceeds its byte budget'});
});
export type VoiceCastingCommand=z.infer<typeof VoiceCastingCommandSchema>;
const AudioReference=z.strictObject({role:z.enum(['identity','clone']),asset:AnchorAssetSchema.refine(value=>value.mediaType==='audio'),slot:Slug,rank:z.int().nonnegative().max(1),plannedInputName:z.string().regex(/^camery-voice-[a-f0-9]{64}\.wav$(?![\s\S])/),transferState:z.literal('required_before_submit')});
const Candidate=z.strictObject({id:StableId,index:z.int().nonnegative().max(7),seed:z.int().nonnegative().max(4_294_967_295).nullable(),callKey:Id,requestDigest:Hash,compiledWorkflowDigest:Hash,expectedAudio:z.literal(1)});
export const VoiceCastingPreparationSchema=z.strictObject({contractVersion:z.literal(1),preparationId:StableId,commandDigest:Hash,tenantId:Id,projectKey:Id,subjectId:Id,authorId:StableId,
  source:z.strictObject({nativeTenantId:StableId,projectId:StableId,packageId:StableId,packageDigest:Hash,contextDigest:Hash,observedAt:z.iso.datetime({precision:3}),readSet:z.array(z.strictObject({id:StableId,version:Revision})).max(32),root:z.strictObject({id:StableId,version:Revision}),rootLock:z.strictObject({id:StableId,version:Revision}).nullable()}),context:VoiceAuditionContextSchema,
  profile:z.strictObject({id:Slug,connectionId:Id,mode:VoiceCastingModePinSchema,configurationDigest:Hash,workflowDigest:Hash,compilerVersion:z.literal('camery.voice-casting/1'),outputNodeId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/)}),
  spokenText:Text(8000).refine(value=>value.trim().length>0),instructions:z.strictObject({layer:z.literal('speech'),text:Text(65_536),warnings:z.array(Text(128)).max(16)}),pronunciation:z.strictObject({format:z.literal('camery.voice-pronunciation/1'),matches:VoiceAuditionContextSchema.shape.pronunciation.shape.matches}),
  references:z.array(AudioReference).max(2),audio:VoiceCastingAudioSpecSchema,candidates:z.array(Candidate).min(1).max(8),cost:VoiceCastingCostSchema,budgetCap:VoiceCastingCommandSchema.shape.budgetCap,
  blockers:z.array(Text(128)).max(16),status:z.literal('prepared_only'),queueState:z.literal('not_enqueued'),budgetState:z.literal('not_reserved'),mediaState:z.literal('not_generated'),connectionState:z.literal('not_probed'),digest:Hash
});
export type VoiceCastingPreparation=z.infer<typeof VoiceCastingPreparationSchema>;
/** Persistence acknowledgement only; actual task, audio and current budget status require their own reads. */
export const VoiceCastingReceiptSchema=z.strictObject({contractVersion:z.literal(1),storageState:z.literal('saved'),createdAt:z.iso.datetime({precision:3}),recordDigest:Hash,preparation:VoiceCastingPreparationSchema});
export type VoiceCastingReceipt=z.infer<typeof VoiceCastingReceiptSchema>;

/** Public response-to-intent binding only; native history, private workflow and audio evidence remain host-owned. */
export function voiceCastingPreparationMatches(command:VoiceCastingCommand,plan:VoiceCastingPreparation):boolean{
  const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
  if(plan.preparationId!==command.preparationId||plan.profile.id!==command.profileId||plan.profile.configurationDigest!==command.expectedProfileDigest||plan.profile.mode.id!==command.mode.id||plan.profile.mode.version!==command.mode.version||plan.profile.mode.digest!==command.mode.digest||plan.context.projectKey!==plan.projectKey||plan.source.projectId!==plan.context.source.projectId||plan.source.packageId!==plan.context.source.packageId||!voiceAuditionContextMatches(command.source,plan.context)||!same(plan.source.root,plan.context.voiceRoot))return false;
  if(command.source.target.kind==='view'?plan.source.rootLock===null:plan.source.rootLock!==null)return false;
  if(plan.spokenText!==plan.context.utterance.text||JSON.stringify(plan.audio)!==JSON.stringify(command.audio)||JSON.stringify(plan.budgetCap)!==JSON.stringify(command.budgetCap)||JSON.stringify(plan.pronunciation.matches)!==JSON.stringify(plan.context.pronunciation.matches))return false;
  const refs=new Map(plan.context.source.readSet.map(pin=>[pin.id,pin]));
  if(plan.source.rootLock){if(refs.has(plan.source.rootLock.id))return false;refs.set(plan.source.rootLock.id,plan.source.rootLock);}
  if(refs.size!==plan.source.readSet.length||new Set(plan.source.readSet.map(pin=>pin.id)).size!==plan.source.readSet.length||plan.source.readSet.some(pin=>{const expected=refs.get(pin.id);return !expected||!same(pin,expected);}))return false;
  const root=plan.context.voiceRoot,spec=root.production;if(spec?.kind!=='voice')return false;
  const expectedReferences:Array<{role:'identity'|'clone';asset:NonNullable<typeof root.asset>}>=[];
  if(command.useRootAudio){if(!root.asset)return false;expectedReferences.push({role:'identity',asset:root.asset});}
  if(spec.source.kind==='cloned')expectedReferences.push({role:'clone',asset:spec.source.referenceAudio});
  if(expectedReferences.length!==plan.references.length||new Set(plan.references.map(ref=>ref.slot)).size!==plan.references.length||plan.references.some((ref,index)=>{const expected=expectedReferences[index]!;return ref.role!==expected.role||ref.rank!==index||JSON.stringify(ref.asset)!==JSON.stringify(expected.asset)||ref.plannedInputName!==`camery-voice-${ref.asset.sha256}.wav`;}))return false;
  return plan.candidates.length===command.candidateIds.length&&plan.candidates.every((candidate,index)=>candidate.index===index&&candidate.id===command.candidateIds[index]&&candidate.seed===command.seeds[index]&&candidate.callKey===`${command.preparationId}-voice-${index}`);
}
