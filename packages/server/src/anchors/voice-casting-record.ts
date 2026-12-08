import {z} from 'zod';
import {ModeDefinition,ModelModeRegistry,ComfyWorkflowTemplate,type JsonObject} from '@camery/model-modes';
import {freeze} from '@camery/methods';
import {VoiceCastingCommandSchema,VoiceCastingPreparationSchema,VoiceCastingReceiptSchema,VOICE_CASTING_COMMAND_BYTES,VOICE_CASTING_PLAN_BYTES,VOICE_CASTING_RECEIPT_BYTES,type VoiceCastingPreparation} from '@camery/ir/voice-casting';
import {voiceAuditionContextMatches} from '@camery/ir/voice-audition-context';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingProfileSchema,VOICE_CASTING_PROFILE_BYTES,VOICE_CASTING_EXECUTION_BYTES,VOICE_CASTING_RECORD_BYTES} from './voice-casting-contracts.js';
import {compileVoiceCastingInstructions} from './voice-casting-instructions.js';
import {estimateVoiceCastingCost} from './voice-casting-cost.js';
import {voiceCastingBlockers} from './voice-casting-policy.js';

const p=VoiceCastingPreparationSchema.shape,Hash=p.digest;
export const VoiceCastingRecordKeySchema=z.strictObject({tenantId:p.tenantId,projectKey:p.projectKey,preparationId:p.preparationId,subjectId:p.subjectId,authorId:p.authorId,target:z.strictObject({tenantId:p.source.shape.nativeTenantId,projectId:p.source.shape.projectId})});
export type VoiceCastingRecordKey=z.infer<typeof VoiceCastingRecordKeySchema>;
export const VoiceCastingExecutionSchema=z.strictObject({command:VoiceCastingCommandSchema,profile:VoiceCastingProfileSchema,profileDigest:Hash,modeDefinition:ModeDefinition,candidates:z.array(p.candidates.element.extend({parameters:z.record(z.string(),z.json())})).min(1).max(8)});
const Body=z.strictObject({contractVersion:z.literal(1),preparation:VoiceCastingPreparationSchema,execution:VoiceCastingExecutionSchema,createdAt:z.iso.datetime({precision:3})});
export const VoiceCastingRecordSchema=Body.extend({recordDigest:Hash});
export type VoiceCastingRecord=z.infer<typeof VoiceCastingRecordSchema>;
export const voiceCastingRecordDigest=(input:unknown,bytes=VOICE_CASTING_RECORD_BYTES)=>projectCommandDigest(input,bytes,'voice casting immutable journal');
const equal=(a:unknown,b:unknown)=>voiceCastingRecordDigest(a)===voiceCastingRecordDigest(b);
function broken(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','voice casting stored '+detail);}
export function voiceCastingRecordKey(value:VoiceCastingPreparation):VoiceCastingRecordKey{return {tenantId:value.tenantId,projectKey:value.projectKey,preparationId:value.preparationId,subjectId:value.subjectId,authorId:value.authorId,target:{tenantId:value.source.nativeTenantId,projectId:value.source.projectId}};}

/** Decode the original only. Saved mode/profile snapshots are replayed without current registry/configuration or a new head. */
export function captureVoiceCastingRecord(input:unknown,key?:VoiceCastingRecordKey):Readonly<VoiceCastingRecord>{
  try{
    const record=captureProjectCommand(VoiceCastingRecordSchema,input,'stored voice casting record',VOICE_CASTING_RECORD_BYTES),{recordDigest,...body}=record,{preparation:plan,execution:e}=record,{digest,...publicBody}=plan,command=e.command,profile=e.profile,mode=e.modeDefinition;
    if(voiceCastingRecordDigest(body)!==recordDigest||voiceCastingRecordDigest(publicBody,VOICE_CASTING_PLAN_BYTES)!==digest||voiceCastingRecordDigest(command,VOICE_CASTING_COMMAND_BYTES)!==plan.commandDigest||voiceCastingRecordDigest(profile,VOICE_CASTING_PROFILE_BYTES)!==e.profileDigest||voiceCastingRecordDigest(mode,VOICE_CASTING_PROFILE_BYTES)!==command.mode.digest)broken('complete digests');
    captureProjectCommand(VoiceCastingExecutionSchema,e,'complete private voice input',VOICE_CASTING_EXECUTION_BYTES);
    if(key&&!equal(voiceCastingRecordKey(plan),key))broken('owner/native scope');
    if(command.preparationId!==plan.preparationId||plan.projectKey!==plan.context.projectKey||plan.source.projectId!==plan.context.source.projectId||plan.source.packageId!==plan.context.source.packageId||!voiceAuditionContextMatches(command.source,plan.context)||voiceCastingRecordDigest(plan.context,VOICE_CASTING_PLAN_BYTES)!==plan.source.contextDigest||!equal(command.audio,plan.audio)||!equal(command.budgetCap,plan.budgetCap)||command.source.target.kind==='view'&&plan.source.rootLock===null||command.source.target.kind==='root'&&plan.source.rootLock!==null)broken('original context, audio and budget');
    const root=plan.context.voiceRoot,spec=root.production;if(spec?.kind!=='voice'||plan.source.root.id!==root.id||plan.source.root.version!==root.version||plan.spokenText!==plan.context.utterance.text)broken('exact voice source and literal text');
    const refs=new Map(plan.context.source.readSet.map(ref=>[ref.id,ref]));if(plan.source.rootLock)refs.set(plan.source.rootLock.id,plan.source.rootLock);
    if(!equal([...refs.values()].toSorted((a,b)=>a.id.localeCompare(b.id)),plan.source.readSet))broken('full native read set');
    if(profile.id!==command.profileId||plan.profile.id!==profile.id||plan.profile.connectionId!==profile.connectionId||!equal(profile.mode,command.mode)||!equal(plan.profile.mode,command.mode)||plan.profile.configurationDigest!==e.profileDigest||command.expectedProfileDigest!==e.profileDigest||plan.profile.workflowDigest!==voiceCastingRecordDigest(profile.workflow,VOICE_CASTING_PROFILE_BYTES)||profile.output.nodeId!==plan.profile.outputNodeId||!equal(profile.output.audio,command.audio)||mode.kind!=='tts'||mode.connector.kind!=='comfyui'||mode.connector.profile!==profile.connectorProfile)broken('installed original configuration');
    const registry=new ModelModeRegistry();registry.register(mode);if(!equal(registry.pin(mode.id,mode.version),command.mode))broken('original mode release');
    const instructions=compileVoiceCastingInstructions(plan.context,command.notes,mode,registry,command.mode);
    if(instructions.layer!==plan.instructions.layer||instructions.text!==plan.instructions.text||!equal(instructions.warnings,plan.instructions.warnings)||!equal(plan.pronunciation,{format:'camery.voice-pronunciation/1',matches:plan.context.pronunciation.matches}))broken('full instruction and pronunciation channels');
    const expectedRoles:Array<{role:'identity'|'clone';asset:NonNullable<typeof root.asset>;slot:string|null}>=[];
    if(command.useRootAudio){if(!root.asset)broken('root identity audio');expectedRoles.push({role:'identity',asset:root.asset,slot:profile.referenceSlots.identity});}
    if(spec.source.kind==='cloned')expectedRoles.push({role:'clone',asset:spec.source.referenceAudio,slot:profile.referenceSlots.clone});
    if(plan.references.length!==expectedRoles.length||Object.keys(profile.referenceParameters).length!==expectedRoles.length||new Set(plan.references.map(ref=>ref.slot)).size!==plan.references.length)broken('complete reference role/slot count');
    for(const [index,ref] of plan.references.entries()){
      const expected=expectedRoles[index]!;if(ref.role!==expected.role||ref.rank!==index||ref.slot!==expected.slot||!equal(ref.asset,expected.asset)||ref.plannedInputName!==`camery-voice-${ref.asset.sha256}.wav`||!Object.hasOwn(profile.referenceParameters,ref.slot))broken('exact audio reference');
      const slots=mode.capabilities.inputSlots;if(slots.verification==='unverified'||!slots.value?.some(slot=>slot.name===ref.slot&&slot.modality==='audio'))broken('declared reference modality');
    }
    if(plan.pronunciation.matches.length&&!profile.pronunciation||command.seeds.some(seed=>profile.parameters.seed===null?seed!==null:seed===null))broken('pronunciation adapter/seed declaration');
    const names=[...Object.keys(profile.staticParameters),profile.parameters.text,profile.parameters.instructions,...(profile.parameters.seed?[profile.parameters.seed]:[]),...(profile.pronunciation?[profile.pronunciation.parameter]:[]),...Object.values(profile.referenceParameters)],mapped=new Set(profile.mappings.map(value=>value.parameter));
    if(new Set(names).size!==names.length||names.length!==mapped.size||names.some(name=>!mapped.has(name)))broken('exact workflow input coverage');
    if(e.candidates.length!==command.candidateIds.length||plan.candidates.length!==e.candidates.length)broken('complete candidate count');
    const template=new ComfyWorkflowTemplate({workflow:profile.workflow as JsonObject,mappings:profile.mappings});
    for(const [index,candidate] of e.candidates.entries()){
      const {parameters,...publicCandidate}=candidate;
      if(candidate.id!==command.candidateIds[index]||candidate.index!==index||candidate.seed!==command.seeds[index]||candidate.callKey!==`${command.preparationId}-voice-${index}`||!equal(publicCandidate,plan.candidates[index]))broken('original candidate identity');
      const values:JsonObject={...profile.staticParameters,[profile.parameters.text]:plan.spokenText,[profile.parameters.instructions]:plan.instructions.text};
      if(profile.parameters.seed)values[profile.parameters.seed]=candidate.seed;if(profile.pronunciation)values[profile.pronunciation.parameter]=JSON.parse(JSON.stringify(plan.pronunciation)) as JsonObject;
      for(const ref of plan.references)values[profile.referenceParameters[ref.slot]!]=ref.plannedInputName;
      if(!equal(values,parameters)||candidate.compiledWorkflowDigest!==voiceCastingRecordDigest(template.compile(parameters as JsonObject),VOICE_CASTING_PROFILE_BYTES))broken('compiled original workflow');
      const request={scope:{tenantId:plan.tenantId,projectKey:plan.projectKey,subjectId:plan.subjectId,authorId:plan.authorId},source:plan.source,commandDigest:plan.commandDigest,profileDigest:e.profileDigest,candidate:{id:candidate.id,index,seed:candidate.seed,callKey:candidate.callKey,compiledWorkflowDigest:candidate.compiledWorkflowDigest},references:plan.references};
      if(candidate.requestDigest!==voiceCastingRecordDigest(request,VOICE_CASTING_PLAN_BYTES))broken('original candidate request digest');
    }
    if(!equal(plan.cost,estimateVoiceCastingCost(mode,plan.candidates.length))||!equal(plan.blockers,voiceCastingBlockers({context:plan.context,mode,cost:plan.cost,budgetCap:plan.budgetCap,observedAt:plan.source.observedAt,referenceCount:plan.references.length})))broken('original bounded quote and preparation facts');
    return record;
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','voice casting immutable record integrity');}
}
export function createVoiceCastingRecord(input:{preparation:unknown;execution:unknown;createdAt:string}):Readonly<VoiceCastingRecord>{
  const body=captureProjectCommand(Body,{contractVersion:1,...input},'new voice casting record',VOICE_CASTING_RECORD_BYTES);return captureVoiceCastingRecord({...body,recordDigest:voiceCastingRecordDigest(body)});
}
/** An acknowledgement encoder, to be called only after the host actually persists and re-reads the original record. */
export function voiceCastingReceipt(input:VoiceCastingRecord){
  const record=captureVoiceCastingRecord(input);return freeze(captureProjectCommand(VoiceCastingReceiptSchema,{contractVersion:1,storageState:'saved',createdAt:record.createdAt,recordDigest:record.recordDigest,preparation:record.preparation},'voice casting persisted receipt',VOICE_CASTING_RECEIPT_BYTES));
}
