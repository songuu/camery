import {z} from 'zod';
import {AgentRegistry,Allocation,BudgetSchema,type Budget} from '@camery/agents';
import {budgetTaskFingerprint} from '@camery/agents/node';
import {freeze} from '@camery/methods';
import {AnchorCastingLaunchCommandSchema,AnchorCastingLaunchReceiptSchema,ANCHOR_CASTING_LAUNCH_BYTES,ANCHOR_CASTING_WORKFLOW,ANCHOR_CASTING_WORKFLOW_VERSION,type AnchorCastingLaunchReceipt,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CastingRecordKeySchema,type CastingRecord,type CastingRecordKey} from './casting-record.js';

export const CASTING_LAUNCH_RECORD_BYTES=131_072;
const Key=CastingRecordKeySchema;
export const CastingLaunchRequestSchema=z.strictObject({key:Key,command:AnchorCastingLaunchCommandSchema});
export const CastingLaunchRecordSchema=z.strictObject({receipt:AnchorCastingLaunchReceiptSchema,allocation:Allocation,agentDefinition:z.record(z.string(),z.json()),recordDigest:AnchorCastingLaunchReceiptSchema.shape.digest});
export type CastingLaunchRecord=z.infer<typeof CastingLaunchRecordSchema>;
export const launchDigest=(value:unknown)=>projectCommandDigest(value,CASTING_LAUNCH_RECORD_BYTES,'anchor casting launch identity');
export const castingTaskId=(key:Pick<CastingRecordKey,'tenantId'|'projectKey'|'preparationId'>)=>'anchor-casting-'+launchDigest({tenantId:key.tenantId,projectKey:key.projectKey,preparationId:key.preparationId});
export const castingAllocationId=(reference:AnchorCastingTaskReference)=>'anchor-casting-'+launchDigest({tenantId:reference.tenantId,taskId:castingTaskId(reference),recordDigest:reference.recordDigest});

/** A registered deterministic host executor is the budget owner; this is not an LLM call or a human approval. */
export function castingBudgetOwner(budget:Budget){
  const definition={id:'anchor-casting-runner',version:'1.0.0',instructions:'Execute only the pinned casting preparation through the trusted Comfy/media host. Preserve every original candidate and seed. Never adopt, publish, change price evidence or repair-generate an unknown call.',tools:[],methods:[],modelTier:'deterministic',writeKinds:[],budget,
    outputSchema:{type:'object',properties:{state:{type:'string',enum:['archived','blocked']},preparationId:{type:'string'},recordDigest:{type:'string'},candidateIds:{type:'array',items:{type:'string'},minItems:1,maxItems:8}},required:['state','preparationId','recordDigest','candidateIds'],additionalProperties:false}};
  const agent=new AgentRegistry().register(definition);return freeze({definition,agent});
}
export function castingLaunchBudget(record:CastingRecord):Budget{
  const p=record.preparation,cost=p.cost;
  if(cost.status!=='estimated'||cost.verification==='unverified'||cost.unitMicros===null||cost.totalMicros===null||cost.currency===null||cost.currency!==p.budgetCap.currency||BigInt(cost.totalMicros)>BigInt(p.budgetCap.maximumMicros)||BigInt(cost.unitMicros)*BigInt(p.candidates.length)!==BigInt(cost.totalMicros)||p.blockers.some(code=>code!=='REFERENCE_TRANSFER_REQUIRED'))throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting launch requires known bounded price and mode capabilities');
  if(BigInt(cost.totalMicros)>BigInt(Number.MAX_SAFE_INTEGER))throw new ProjectApplicationError('INPUT_LIMIT','anchor casting shared budget precision');
  return captureProjectCommand(BudgetSchema,{maxSteps:p.candidates.length,maxTokens:0,maxCostMicros:Number(cost.totalMicros),currency:cost.currency},'anchor casting image-only reservation',4096);
}
export function captureCastingLaunch(input:unknown,key?:CastingRecordKey):Readonly<CastingLaunchRecord>{
  try{
    const record=captureProjectCommand(CastingLaunchRecordSchema,input,'anchor casting immutable launch',CASTING_LAUNCH_RECORD_BYTES),{recordDigest,...body}=record,r=record.receipt,{digest,...receiptBody}=r,ref=r.reference,a=record.allocation;
    if(recordDigest!==launchDigest(body)||digest!==projectCommandDigest(receiptBody,ANCHOR_CASTING_LAUNCH_BYTES)||r.commandDigest!==launchDigest(r.command))throw new Error();
    if(launchDigest({tenantId:r.tenantId,projectKey:r.projectKey,subjectId:r.subjectId,authorId:r.authorId})!==launchDigest({tenantId:ref.tenantId,projectKey:ref.projectKey,subjectId:ref.subjectId,authorId:ref.authorId})||ref.launchId!==r.command.launchId||ref.preparationId!==r.command.preparationId||ref.recordDigest!==r.command.expectedRecordDigest||ref.preparationDigest!==r.command.expectedPreparationDigest||r.task.id!==castingTaskId(ref)||r.budget.allocationId!==castingAllocationId(ref))throw new Error();
    if(key&&(key.tenantId!==r.tenantId||key.projectKey!==r.projectKey||key.subjectId!==r.subjectId||key.authorId!==r.authorId||key.preparationId!==ref.preparationId||key.target.tenantId!==ref.nativeTenantId||key.target.projectId!==ref.nativeProjectId))throw new Error();
    if(a.tenantId!==r.tenantId||a.projectId!==r.projectKey||a.taskId!==r.task.id||a.allocationId!==r.budget.allocationId||a.state!=='held'||a.confirmation!==null||a.budget.currency!==r.budget.currency||String(a.budget.maxCostMicros)!==r.budget.reservedMicros||a.budget.maxSteps!==r.budget.maxSteps||a.budget.maxTokens!==0||launchDigest(a.agent)!==launchDigest(r.budget.agent)||launchDigest(new AgentRegistry().register(record.agentDefinition))!==launchDigest(a.agent))throw new Error();
    if(launchDigest(record.agentDefinition['budget'])!==launchDigest(a.budget))throw new Error();
    const fingerprint=budgetTaskFingerprint({tenant_id:r.tenantId,task_id:r.task.id,workflow:ANCHOR_CASTING_WORKFLOW,version:ANCHOR_CASTING_WORKFLOW_VERSION,input:ref,max_attempts:1,enqueue_identity:r.createdAt.slice(0,-1)+'000',status:'queued'});
    if(a.taskFingerprint!==fingerprint)throw new Error();return record;
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','anchor casting original launch integrity');}
}
export function createCastingLaunchRecord(input:Omit<CastingLaunchRecord,'recordDigest'>):Readonly<CastingLaunchRecord>{return captureCastingLaunch({...input,recordDigest:launchDigest(input)});}
export function originalCastingLaunch(receipt:AnchorCastingLaunchReceipt,record:CastingRecord){
  if(receipt.command.expectedRecordDigest!==record.recordDigest||receipt.command.expectedPreparationDigest!==record.preparation.digest)throw new ProjectApplicationError('CONFLICT','anchor casting launch preparation pin');return receipt;
}
