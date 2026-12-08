import {AccessError,authorize,parseIdentity} from '@camery/access';
import {z} from 'zod';
import {captureScreenplayGenerationProgress,screenplayGenerationTaskId,type ScreenplayHost} from '@camery/script/screenplay/node';
import {ScreenplayTaskQuerySchema,ScreenplayTaskHeaderSchema,ScreenplayTaskValueQuerySchema,ScreenplayTaskValuePageSchema} from '@camery/ir/screenplay-task';
import type {ScreenplayTaskQuery} from '@camery/ir/screenplay-task';
import {captureProjectCommand} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {continuityValueBytes} from './projects/continuity-value-bytes.js';
import {encodeReadCursor,decodeReadCursor} from './projects/read-cursor.js';
import type {ScreenplayLaunchOptions} from './screenplay-launch-options.js';
interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,value:unknown)=>captureProjectCommand(schema,value,'screenplay task request',32768),position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
function fail(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','screenplay task '+operation);}
export class ScreenplayTaskApplication{
  constructor(private readonly tenantId:string,private readonly options?:ScreenplayLaunchOptions){if(options&&options.tenantId!==tenantId)throw new Error('Screenplay task tenant mismatch');}
  private context(input:Context){const subject=parseIdentity(input.subject),projectId=capture(ScreenplayTaskHeaderSchema.shape.projectKey,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');if(this.options&&this.options.projectId!==projectId)throw new AccessError('FORBIDDEN');const scope={tenantId:this.tenantId,projectId},host:ScreenplayHost={actor:{kind:'human',id:subject.userId},scope,at:new Date().toISOString(),authorize:request=>request.action==='screenplay:read'&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};return {subject,scope,host};}
  capabilities(input:Context){const context=this.context(input);return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled:!!this.options?.taskEvidence,readOnly:true as const,ownerScoped:true as const};}
  private async source(context:ReturnType<ScreenplayTaskApplication['context']>,query:ScreenplayTaskQuery){
    if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay task source unavailable');const key={...context.scope,runId:query.runId},p=captureScreenplayGenerationProgress(key,await this.options.store.read(key,context.host)),run=p.run;
    if(run.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');if(run.digest!==query.expectedRunDigest)throw new ProjectApplicationError('CONFLICT','screenplay task selected run changed');
    return {key,digest:run.digest,createdAt:run.createdAt,execution:run.execution,candidateId:run.candidateId,generatedDigest:p.candidate?.digest??null,deliveryDigest:p.delivery?.digest??null,preparationDigest:p.delivery?.preparationDigest??null};
  }
  private async load(input:Context,query:ScreenplayTaskQuery){
    const context=this.context(input),first=await this.source(context,query),reader=this.options?.taskEvidence;if(!reader)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay task evidence unavailable');
    const snapshot=await reader.read({...first.key,runDigest:first.digest,createdAt:first.createdAt,execution:first.execution}),source=await this.source(context,query),taskId=screenplayGenerationTaskId(source.key),task=snapshot.task;
    // Source and task live in separate stores. A witnessed task delivery must precede this later historical source read.
    let businessOutcome:'not_loaded'|'awaiting_review'|'blocked'='not_loaded';
    if(task?.status==='succeeded'){
      if(snapshot.steps.some(step=>step.status!=='completed'))fail('successful journal incomplete');
      const value=z.object({state:z.enum(['awaiting_review','blocked']),runDigest:z.string(),generatedDigest:z.string().optional()}).safeParse(task.output);if(!value.success||value.data.runDigest!==source.digest)fail('task outcome binding');
      if(value.data.state==='awaiting_review'){const delivered=z.strictObject({state:z.literal('awaiting_review'),runDigest:z.string(),generatedDigest:z.string(),candidateId:z.string(),preparationDigest:z.string()}).safeParse(task.output);if(!delivered.success||!source.deliveryDigest||delivered.data.generatedDigest!==source.generatedDigest||delivered.data.candidateId!==source.candidateId||delivered.data.preparationDigest!==source.preparationDigest)fail('actual generation delivery');}
      else if(value.data.generatedDigest!==undefined&&value.data.generatedDigest!==source.generatedDigest)fail('blocked generated result');businessOutcome=value.data.state;
    }
    const full={run:{key:source.key,digest:source.digest,candidateId:source.candidateId,generatedDigest:source.generatedDigest,deliveryDigest:source.deliveryDigest,preparationDigest:source.preparationDigest},task:snapshot.task,steps:snapshot.steps,events:snapshot.events,budget:snapshot.budget},value=continuityValueBytes(full);
    const body={contractVersion:1 as const,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,runId:query.runId,runDigest:source.digest,taskId,recordDigest:value.reference.digest,observedAt:snapshot.observedAt,task:task?{status:task.status,attempts:task.attempts,fence:task.fence,maxAttempts:task.maxAttempts}:null,steps:{total:snapshot.steps.length,completed:snapshot.steps.filter(step=>step.status==='completed').length,failed:snapshot.steps.filter(step=>step.status==='failed').length,externalRunning:snapshot.steps.filter(step=>step.kind==='external'&&step.status==='running').length,externalUnknown:snapshot.steps.filter(step=>step.kind==='external'&&step.status==='unknown').length},eventCount:snapshot.events.length,budgetEventCount:snapshot.budget.events.length,budget:{availability:snapshot.budget.allocation?'recorded' as const:snapshot.budget.definition?'not_allocated' as const:'not_found' as const,currency:snapshot.budget.definition?.currency??null,allocation:snapshot.budget.allocation,liveUsage:'unknown' as const,paymentStatus:'not_loaded' as const},businessOutcome,record:value.reference,sourceStatus:'task_budget_snapshot' as const,baseCurrentness:'not_checked' as const,humanReview:'not_loaded' as const,nativeAdoptionProof:'not_loaded' as const,handoffProof:'not_loaded' as const};
    return {context,header:captureProjectCommand(ScreenplayTaskHeaderSchema,body,'screenplay task header',983040),value};
  }
  async header(input:Context&{command:unknown}){return (await this.load(input,capture(ScreenplayTaskQuerySchema,input.command))).header;}
  async value(input:Context&{command:unknown}){
    const query=capture(ScreenplayTaskValueQuerySchema,input.command),loaded=await this.load(input,{runId:query.runId,expectedRunDigest:query.expectedRunDigest});if(loaded.header.recordDigest!==query.expectedRecordDigest)throw new ProjectApplicationError('CONFLICT','screenplay task snapshot changed');
    const binding={kind:'screenplay-task-value',tenantId:loaded.header.tenantId,projectId:loaded.header.projectKey,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,runId:query.runId,runDigest:query.expectedRunDigest,taskId:loaded.header.taskId,recordDigest:loaded.header.recordDigest},offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(offset>=loaded.value.data.length)throw new ProjectApplicationError('INVALID_INPUT','screenplay task byte offset');const end=Math.min(offset+(query.limit??262144),loaded.value.data.length);
    return captureProjectCommand(ScreenplayTaskValuePageSchema,{contractVersion:1,tenantId:binding.tenantId,projectKey:binding.projectId,subjectId:binding.userId,runId:binding.runId,runDigest:binding.runDigest,taskId:binding.taskId,recordDigest:binding.recordDigest,total:loaded.value.data.length,offset,data:loaded.value.data.subarray(offset,end).toString('base64url'),nextCursor:end<loaded.value.data.length?encodeReadCursor(binding,{offset:end}):null},'screenplay task value response',983040);
  }
}
