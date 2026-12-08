import {z} from 'zod';
import {AgentRegistry,Allocation,type Budget} from '@camery/agents';
import {budgetTaskFingerprint} from '@camery/agents/node';
import {Pin} from '@camery/methods';
import {AppearanceRecognitionSourceSchema} from '@camery/ir/appearance-recognition';
import {AppearanceRecognitionStartCommandSchema,AppearanceRecognitionTaskReferenceSchema,AppearanceRecognitionLaunchReceiptSchema,APPEARANCE_RECOGNITION_WORKFLOW,APPEARANCE_RECOGNITION_WORKFLOW_VERSION,type AppearanceRecognitionTaskReference} from '@camery/ir/appearance-recognition-run';
import {prepareAppearanceRecognition,createAppearanceRecognitionMethodPack,captureAppearanceRecognitionSource} from '@camery/script/appearance/node';
import {EpisodeExecutionSchema,executionForEpisodes} from '@camery/script/node';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

export const APPEARANCE_RECOGNITION_RECORD_BYTES=1_310_720;
const s=AppearanceRecognitionSourceSchema.shape,StableId=AppearanceRecognitionStartCommandSchema.shape.runId;
export const AppearanceRecognitionKeySchema=z.strictObject({tenantId:s.tenantId,projectKey:s.projectKey,runId:StableId,subjectId:s.subjectId,authorId:StableId,target:z.strictObject({tenantId:StableId,projectId:StableId})});
export type AppearanceRecognitionKey=z.infer<typeof AppearanceRecognitionKeySchema>;
export const AppearanceRecognitionProfileSchema=z.strictObject({id:AppearanceRecognitionStartCommandSchema.shape.profileId,execution:EpisodeExecutionSchema,label:z.string().min(1).max(256).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0')).optional(),description:z.string().max(2000).refine(value=>value.isWellFormed()&&!value.includes('\0')).optional()});
export type AppearanceRecognitionProfile=z.infer<typeof AppearanceRecognitionProfileSchema>;
const RunBody=z.strictObject({contractVersion:z.literal(1),key:AppearanceRecognitionKeySchema,command:AppearanceRecognitionStartCommandSchema,source:AppearanceRecognitionSourceSchema,profile:AppearanceRecognitionProfileSchema,method:Pin,inputDigest:s.digest,createdAt:z.iso.datetime({precision:3})});
export const AppearanceRecognitionRunSchema=RunBody.extend({digest:s.digest});
export type AppearanceRecognitionRun=z.infer<typeof AppearanceRecognitionRunSchema>;
const Record=z.strictObject({run:AppearanceRecognitionRunSchema,receipt:AppearanceRecognitionLaunchReceiptSchema,allocation:Allocation,agentDefinition:z.record(z.string(),z.json()),recordDigest:s.digest});
export type AppearanceRecognitionRecord=z.infer<typeof Record>;
export const appearanceRecognitionDigest=(value:unknown)=>projectCommandDigest(value,APPEARANCE_RECOGNITION_RECORD_BYTES,'appearance recognition original record');
const same=(a:unknown,b:unknown)=>appearanceRecognitionDigest(a)===appearanceRecognitionDigest(b);
export const appearanceRecognitionTaskId=(key:Pick<AppearanceRecognitionKey,'tenantId'|'projectKey'|'runId'>)=>'appearance-recognition-'+appearanceRecognitionDigest({tenantId:key.tenantId,projectKey:key.projectKey,runId:key.runId});
export const appearanceRecognitionAllocationId=(reference:AppearanceRecognitionTaskReference)=>'appearance-recognition-'+appearanceRecognitionDigest({tenantId:reference.tenantId,taskId:appearanceRecognitionTaskId(reference),runDigest:reference.runDigest});
export function appearanceRecognitionReference(run:AppearanceRecognitionRun):AppearanceRecognitionTaskReference{const key=run.key;return captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,{contractVersion:1,tenantId:key.tenantId,projectKey:key.projectKey,subjectId:key.subjectId,authorId:key.authorId,nativeTenantId:key.target.tenantId,nativeProjectId:key.target.projectId,runId:key.runId,runDigest:run.digest},'appearance recognition task reference',8192);}
export function appearanceRecognitionAgent(profile:AppearanceRecognitionProfile,method:z.infer<typeof Pin>){
  const execution=executionForEpisodes(profile.execution),budget:Budget={maxSteps:1,maxTokens:execution.reservation.tokens,maxCostMicros:execution.reservation.costMicros,currency:execution.currency},definition={id:'appearance-recognizer',version:'1.0.0',instructions:'Use only the pinned original appearance method and exact native script text. Propose observations with literal evidence. Never approve, adopt, publish, invent media or retry an unknown call.',tools:[],methods:[method],modelTier:'balanced',writeKinds:[],budget,outputSchema:createAppearanceRecognitionMethodPack().manifest.outputSchema},agent=new AgentRegistry().register(definition);return {definition,agent,budget};
}
/** Historical integrity only: new-run flags, current native state and current installed profiles are not consulted. */
export function captureAppearanceRecognitionRecord(input:unknown,expectedKey?:AppearanceRecognitionKey):AppearanceRecognitionRecord{
  try{
    const value=captureProjectCommand(Record,input,'stored appearance recognition launch',APPEARANCE_RECOGNITION_RECORD_BYTES),{recordDigest,...body}=value,{run,receipt:r,allocation:a}=value,{digest,...runBody}=run,{digest:receiptDigest,...receiptBody}=r,key=run.key,command=run.command,source=captureAppearanceRecognitionSource(run.source),prepared=prepareAppearanceRecognition(source),owner=appearanceRecognitionAgent(run.profile,run.method),reference=appearanceRecognitionReference(run);
    if(recordDigest!==appearanceRecognitionDigest(body)||digest!==appearanceRecognitionDigest(runBody)||receiptDigest!==appearanceRecognitionDigest(receiptBody)||expectedKey&&!same(expectedKey,key)||source.tenantId!==key.tenantId||source.projectKey!==key.projectKey||source.subjectId!==key.subjectId||source.nativeTenantId!==key.target.tenantId||source.context.projectId!==key.target.projectId||key.runId!==command.runId||source.digest!==command.expectedSourceDigest||!same(command.source,source.command)||command.profileId!==run.profile.id||command.expectedProfileDigest!==appearanceRecognitionDigest(run.profile)||!same(prepared.method,run.method)||prepared.inputDigest!==run.inputDigest)throw new Error();
    if(!same(r.command,command)||r.commandDigest!==appearanceRecognitionDigest(command)||r.tenantId!==key.tenantId||r.projectKey!==key.projectKey||r.subjectId!==key.subjectId||r.authorId!==key.authorId||r.createdAt!==run.createdAt||r.sourceDigest!==source.digest||r.contextDigest!==source.contextDigest||r.profileDigest!==command.expectedProfileDigest||!same(r.method,run.method)||!same(r.reference,reference)||r.task.id!==appearanceRecognitionTaskId(key))throw new Error();
    if(a.tenantId!==key.tenantId||a.projectId!==key.projectKey||a.taskId!==r.task.id||a.allocationId!==appearanceRecognitionAllocationId(reference)||a.state!=='held'||a.confirmation!==null||!same(a.budget,owner.budget)||!same(a.agent,owner.agent)||!same(value.agentDefinition,owner.definition)||r.budget.allocationId!==a.allocationId||!same(r.budget.agent,a.agent)||r.budget.currency!==a.budget.currency||r.budget.reservedTokens!==a.budget.maxTokens||r.budget.reservedCostMicros!==a.budget.maxCostMicros)throw new Error();
    if(a.taskFingerprint!==budgetTaskFingerprint({tenant_id:key.tenantId,task_id:r.task.id,workflow:APPEARANCE_RECOGNITION_WORKFLOW,version:APPEARANCE_RECOGNITION_WORKFLOW_VERSION,input:reference,max_attempts:1,enqueue_identity:r.createdAt.slice(0,-1)+'000',status:'queued'}))throw new Error();return value;
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition immutable original launch');}
}
