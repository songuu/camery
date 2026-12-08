import {z} from 'zod';
import {AgentRegistry,Allocation,BudgetSchema,type Budget} from '@camery/agents';
import {budgetTaskFingerprint} from '@camery/agents/node';
import {freeze} from '@camery/methods';
import {VoiceCastingLaunchCommandSchema,VoiceCastingLaunchReceiptSchema,VOICE_CASTING_LAUNCH_BYTES,VOICE_CASTING_WORKFLOW,VOICE_CASTING_WORKFLOW_VERSION,type VoiceCastingLaunchReceipt,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingRecordKeySchema,type VoiceCastingRecord,type VoiceCastingRecordKey} from './voice-casting-record.js';
import {voiceCastingBlockers} from './voice-casting-policy.js';

export const VOICE_CASTING_LAUNCH_RECORD_BYTES=131_072;
export const VoiceCastingLaunchRequestSchema=z.strictObject({key:VoiceCastingRecordKeySchema,command:VoiceCastingLaunchCommandSchema});
export const VoiceCastingLaunchRecordSchema=z.strictObject({receipt:VoiceCastingLaunchReceiptSchema,allocation:Allocation,agentDefinition:z.record(z.string(),z.json()),recordDigest:VoiceCastingLaunchReceiptSchema.shape.digest});
export type VoiceCastingLaunchRecord=z.infer<typeof VoiceCastingLaunchRecordSchema>;
export const voiceLaunchDigest=(input:unknown)=>projectCommandDigest(input,VOICE_CASTING_LAUNCH_RECORD_BYTES,'voice original launch identity');
export const voiceCastingTaskId=(key:Pick<VoiceCastingRecordKey,'tenantId'|'projectKey'|'preparationId'>)=>'voice-casting-'+voiceLaunchDigest({tenantId:key.tenantId,projectKey:key.projectKey,preparationId:key.preparationId});
export const voiceCastingAllocationId=(reference:VoiceCastingTaskReference)=>'voice-casting-'+voiceLaunchDigest({tenantId:reference.tenantId,taskId:voiceCastingTaskId(reference),recordDigest:reference.recordDigest});

/** Deterministic budget owner; no LLM, adoption, repair generation or automatic settlement. */
export function voiceCastingBudgetOwner(budget:Budget){
  const definition={id:'voice-casting-runner',version:'1.0.0',instructions:'Execute only the original pinned voice candidates through the trusted Comfy/audio host. Preserve spoken text, instruction channels, pronunciation hints, reference audio and explicit seeds. Re-read current source and authorization before new paid effects. Never auto-reprompt an unknown call, adopt, publish, change original price evidence or settle unknown usage.',tools:[],methods:[],modelTier:'deterministic',writeKinds:[],budget,
    outputSchema:{type:'object',properties:{state:{type:'string',enum:['archived','blocked']},preparationId:{type:'string'},recordDigest:{type:'string'},candidateIds:{type:'array',items:{type:'string'},minItems:1,maxItems:8}},required:['state','preparationId','recordDigest','candidateIds'],additionalProperties:false}};
  return freeze({definition,agent:new AgentRegistry().register(definition)});
}
export function voiceCastingLaunchBudget(record:VoiceCastingRecord,sourceCheckedAt:string):Budget{
  const observedAt=captureProjectCommand(z.iso.datetime({precision:3}),sourceCheckedAt,'voice launch source observation time',1024),p=record.preparation,cost=p.cost;
  const blockers=voiceCastingBlockers({context:p.context,mode:record.execution.modeDefinition,cost,budgetCap:p.budgetCap,observedAt,referenceCount:p.references.length});
  if(cost.status!=='estimated'||cost.verification==='unverified'||cost.unitMicros===null||cost.totalMicros===null||cost.currency===null||cost.currency!==p.budgetCap.currency||BigInt(cost.totalMicros)>BigInt(p.budgetCap.maximumMicros)||BigInt(cost.unitMicros)*BigInt(p.candidates.length)!==BigInt(cost.totalMicros)||blockers.some(code=>code!=='AUDIO_REFERENCE_TRANSFER_REQUIRED'))throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice launch requires current declared authorization, conflict-free text and known bounded price/capabilities');
  if(BigInt(cost.totalMicros)>BigInt(Number.MAX_SAFE_INTEGER))throw new ProjectApplicationError('INPUT_LIMIT','voice shared budget precision');
  return captureProjectCommand(BudgetSchema,{maxSteps:p.candidates.length,maxTokens:0,maxCostMicros:Number(cost.totalMicros),currency:cost.currency},'voice original project reservation',4096);
}
export function captureVoiceCastingLaunch(input:unknown,key?:VoiceCastingRecordKey):Readonly<VoiceCastingLaunchRecord>{
  try{
    const record=captureProjectCommand(VoiceCastingLaunchRecordSchema,input,'voice immutable launch',VOICE_CASTING_LAUNCH_RECORD_BYTES),{recordDigest,...body}=record,r=record.receipt,{digest,...receiptBody}=r,ref=r.reference,allocation=record.allocation;
    if(recordDigest!==voiceLaunchDigest(body)||digest!==projectCommandDigest(receiptBody,VOICE_CASTING_LAUNCH_BYTES)||r.commandDigest!==voiceLaunchDigest(r.command))throw new Error();
    if(voiceLaunchDigest({tenantId:r.tenantId,projectKey:r.projectKey,subjectId:r.subjectId,authorId:r.authorId})!==voiceLaunchDigest({tenantId:ref.tenantId,projectKey:ref.projectKey,subjectId:ref.subjectId,authorId:ref.authorId})||ref.launchId!==r.command.launchId||ref.preparationId!==r.command.preparationId||ref.recordDigest!==r.command.expectedRecordDigest||ref.preparationDigest!==r.command.expectedPreparationDigest||r.task.id!==voiceCastingTaskId(ref)||r.budget.allocationId!==voiceCastingAllocationId(ref))throw new Error();
    if(key&&(key.tenantId!==r.tenantId||key.projectKey!==r.projectKey||key.subjectId!==r.subjectId||key.authorId!==r.authorId||key.preparationId!==ref.preparationId||key.target.tenantId!==ref.nativeTenantId||key.target.projectId!==ref.nativeProjectId))throw new Error();
    if(allocation.tenantId!==r.tenantId||allocation.projectId!==r.projectKey||allocation.taskId!==r.task.id||allocation.allocationId!==r.budget.allocationId||allocation.state!=='held'||allocation.confirmation!==null||allocation.budget.currency!==r.budget.currency||String(allocation.budget.maxCostMicros)!==r.budget.reservedMicros||allocation.budget.maxSteps!==r.budget.maxSteps||allocation.budget.maxTokens!==0||voiceLaunchDigest(allocation.agent)!==voiceLaunchDigest(r.budget.agent)||voiceLaunchDigest(new AgentRegistry().register(record.agentDefinition))!==voiceLaunchDigest(allocation.agent)||voiceLaunchDigest(record.agentDefinition['budget'])!==voiceLaunchDigest(allocation.budget))throw new Error();
    const fingerprint=budgetTaskFingerprint({tenant_id:r.tenantId,task_id:r.task.id,workflow:VOICE_CASTING_WORKFLOW,version:VOICE_CASTING_WORKFLOW_VERSION,input:ref,max_attempts:1,enqueue_identity:r.createdAt.slice(0,-1)+'000',status:'queued'});if(allocation.taskFingerprint!==fingerprint)throw new Error();return record;
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','voice original launch integrity');}
}
export function createVoiceCastingLaunchRecord(input:Omit<VoiceCastingLaunchRecord,'recordDigest'>){return captureVoiceCastingLaunch({...input,recordDigest:voiceLaunchDigest(input)});}
export function originalVoiceCastingLaunch(receipt:VoiceCastingLaunchReceipt,record:VoiceCastingRecord){
  if(receipt.command.expectedRecordDigest!==record.recordDigest||receipt.command.expectedPreparationDigest!==record.preparation.digest)throw new ProjectApplicationError('CONFLICT','voice launch original preparation pin');
  const budget=voiceCastingLaunchBudget(record,receipt.sourceCheckedAt),owner=voiceCastingBudgetOwner(budget);
  if(!Object.is(budget.maxCostMicros,Number(receipt.budget.reservedMicros))||budget.currency!==receipt.budget.currency||budget.maxSteps!==receipt.budget.maxSteps||voiceLaunchDigest(owner.agent)!==voiceLaunchDigest(receipt.budget.agent))throw new ProjectApplicationError('STORAGE_FAILED','voice launch original reservation binding');return receipt;
}
