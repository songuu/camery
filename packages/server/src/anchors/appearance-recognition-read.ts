import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {Allocation,UsageSchema,meterModelUsage} from '@camery/agents';
import {ModelReceiptSchema} from '@camery/methods';
import {createAppearanceRecognizedCandidate} from '@camery/script/appearance/node';
import {stepIdempotencyKey} from '@camery/durable';
import {AppearanceRecognitionOutputSchema,AppearanceRecognitionError} from '@camery/ir/appearance-recognition';
import {AppearanceRecognitionTaskReferenceSchema,type AppearanceRecognitionTaskReference} from '@camery/ir/appearance-recognition-run';
import {APPEARANCE_RECOGNITION_READ_BYTES,AppearanceRecognitionProgressSchema,AppearanceRecognitionResultQuerySchema,AppearanceRecognitionResultPageSchema,type AppearanceRecognitionResultQuery} from '@camery/ir/appearance-recognition-read';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {PostgresAppearanceRecognitionExecution} from './appearance-recognition-execution.js';
import {createAppearanceRecognitionPolicy} from './appearance-recognition-policy.js';
import {appearanceRecognitionDigest as hash} from './appearance-recognition-record.js';
import {appearanceRecognitionCallId,appearanceRecognitionResultDigest as resultHash,appearanceRecognitionResultReference,captureAppearanceRecognitionResult,APPEARANCE_RECOGNITION_PERSIST_STEP} from './appearance-recognition-result.js';
import {AppearanceRecognitionTailProofSchema,type AppearanceRecognitionTailProof,type AppearanceRecognitionTailObservation} from './appearance-recognition-tail.js';

type Frame=Awaited<ReturnType<PostgresAppearanceRecognitionExecution['observeInTransaction']>>;
type Journal={step_key:string;kind:string;status:string;position:number;input:unknown;output:unknown;fingerprint:string;idempotency_key:string};
const Hash=AppearanceRecognitionTaskReferenceSchema.shape.runDigest,count=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),Usage=UsageSchema;
const Completed=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('result'),output:z.strictObject({kind:z.literal('finish'),output:AppearanceRecognitionOutputSchema}),usage:Usage,outcome:z.enum(['completed','not_applicable']),modelCall:ModelReceiptSchema}),
  z.strictObject({kind:z.literal('error'),code:z.string().regex(/^[A-Z_]{1,64}$(?![\s\S])/),usage:Usage,outcome:z.enum(['completed','not_applicable','not_sent','rejected'])}),
]);
const ResultReference=z.strictObject({runDigest:Hash,sourceDigest:Hash,generatedDigest:Hash});
const Blocked=z.strictObject({state:z.literal('blocked'),reason:z.string().regex(/^[A-Z_]{1,64}$(?![\s\S])/).nullable(),runDigest:Hash,charged:z.strictObject({tokens:count,costMicros:count}),usageUnknown:z.boolean()});
function fail(context:string):never{throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition read '+context);}
function source(frame:Frame){const s=frame.record.run.source,c=s.context;return {digest:s.digest,contextDigest:s.contextDigest,projectId:c.projectId,packageId:c.packageId,snapshotRevision:c.snapshotRevision,writeVersion:s.command.expectedWriteVersion,episode:c.episode,character:{id:c.character.id,version:c.character.version,label:c.character.label},currentState:'not_loaded' as const};}
function splitPair(text:string,index:number){return index>0&&index<text.length&&text.charCodeAt(index-1)>=0xD800&&text.charCodeAt(index-1)<=0xDBFF&&text.charCodeAt(index)>=0xDC00&&text.charCodeAt(index)<=0xDFFF;}
/** One task-locked DB observation. Reads never complete missing steps, regenerate, save or infer a human decision. */
export class PostgresAppearanceRecognitionRead{
  private readonly execution:PostgresAppearanceRecognitionExecution;
  private readonly tenantId:string;
  constructor(private readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema.shape.tenantId,tenantId,'appearance recognition reader tenant',1024);this.execution=new PostgresAppearanceRecognitionExecution(pool,this.tenantId);}
  private reference(input:unknown){const ref=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,input,'appearance recognition read original',8192);if(ref.tenantId!==this.tenantId)throw new ProjectApplicationError('NOT_FOUND','appearance recognition reader tenant');return ref;}
  private async read<T>(reference:AppearanceRecognitionTaskReference,action:(client:PoolClient,frame:Frame)=>Promise<T>){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);try{return await projectCommandTransaction(this.pool,'appearance recognition original observation',async client=>{const frame=await this.execution.observeInTransaction(client,reference,controller.signal),result=await action(client,frame);controller.signal.throwIfAborted();return result;});}finally{clearTimeout(timer);}}
  private async journal(client:PoolClient,frame:Frame){
    const r=frame.record,reference=r.receipt.reference,taskKey={tenantId:reference.tenantId,taskId:frame.taskId},policy=createAppearanceRecognitionPolicy(r,{async run(){throw new Error('Read policy cannot invoke a model');}}),kind=r.run.profile.execution.evidence==='live_model'?'external':'replayable';
    const allocationInput={tenantId:reference.tenantId,taskId:frame.taskId,projectId:reference.projectKey,allocationId:r.allocation.allocationId,agent:r.allocation.agent,budget:r.allocation.budget};
    const expected=[{key:'budget.allocate',kind:'replayable',input:allocationInput},{key:'agent.bind',kind:'replayable',input:policy.decisionInput.policy},{key:'agent.0.decision',kind,input:policy.decisionInput},{key:APPEARANCE_RECOGNITION_PERSIST_STEP,kind:'replayable',input:null}];
    const rows=await client.query<Journal>('SELECT step_key,kind,status,position,input,output,fingerprint,idempotency_key FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 ORDER BY position LIMIT 5',[reference.tenantId,frame.taskId]);if(rows.rows.length>4)fail('complete journal limit');
    const steps=new Map<string,Journal>();for(const [index,row]of rows.rows.entries()){
      const spec=expected[index];if(!spec||row.position!==index||row.step_key!==spec.key||row.kind!==spec.kind||!['running','waiting','completed','failed','unknown'].includes(row.status)||row.idempotency_key!==stepIdempotencyKey(taskKey,spec.key))fail('original journal key, kind or order');
      let input:unknown=spec.input;if(index===3){input=captureProjectCommand(ResultReference,row.input,'recognition persist reference observation',8192);const ref=input as z.infer<typeof ResultReference>;if(ref.runDigest!==reference.runDigest||ref.sourceDigest!==r.run.source.digest||frame.candidate&&hash(ref)!==hash(appearanceRecognitionResultReference(reference,frame.candidate)))fail('persist original result binding');}
      if(hash(row.input)!==hash(input)||row.fingerprint!==hash({kind:spec.kind,input}))fail('original complete journal input');steps.set(row.step_key,row);
    }
    const allocation=steps.get('budget.allocate');if(allocation?.status==='completed'&&hash(captureProjectCommand(Allocation,allocation.output,'recognition allocation observation',16384))!==hash(r.allocation))fail('original budget journal');const bind=steps.get('agent.bind');if(bind?.status==='completed'&&bind.output!==null)fail('agent binding journal output');
    const decision=steps.get('agent.0.decision');let observed:null|{state:'response_recorded'|'error_recorded';outcome:'completed'|'not_applicable'|'not_sent'|'rejected';code:string|null;usage:z.infer<typeof Usage>}=null;
    if(decision?.status==='completed'){
      const actual=captureProjectCommand(Completed,decision.output,'recognition recorded model completion',1_048_576),e=r.run.profile.execution,live=e.evidence==='live_model';
      if(actual.kind==='result'){const model=actual.modelCall;if(actual.outcome!==(live?'completed':'not_applicable')||model.tenantId!==reference.tenantId||model.connectionId!==e.connectionId||model.modeDigest!==e.modeDigest||model.modelIdentity!==e.modelIdentity||model.evidence!==e.evidence||model.callId!==appearanceRecognitionCallId(frame.key)||model.inputDigest!==r.run.inputDigest||model.outputDigest!==resultHash(actual.output.output)||hash(actual.usage)!==hash(meterModelUsage(model.usage,e.pricing,live).usage))fail('actual original model completion');observed={state:'response_recorded',outcome:actual.outcome,code:null,usage:actual.usage};}
      else{if(live&&actual.outcome==='not_applicable')fail('recorded error outcome');observed={state:'error_recorded',outcome:actual.outcome,code:actual.code,usage:actual.usage};}
    }
    const persist=steps.get(APPEARANCE_RECOGNITION_PERSIST_STEP);if(persist?.status==='completed'&&(!frame.candidate||hash(persist.output)!==hash(appearanceRecognitionResultReference(reference,frame.candidate))))fail('complete persistence needs actual saved result');
    return {steps,decision:observed,status:(key:string)=>steps.get(key)?.status??'not_recorded'};
  }
  private async knownTail(client:PoolClient,frame:Frame):Promise<AppearanceRecognitionTailObservation>{
    if(frame.task.status==='reconciling')return {state:'manual_required',reason:'EXTERNAL_OUTCOME_UNKNOWN'};
    if(frame.task.status!=='failed')return {state:'not_failed',status:frame.task.status};
    const journal=await this.journal(client,frame),record=frame.record,decision=journal.steps.get('agent.0.decision'),persist=journal.steps.get(APPEARANCE_RECOGNITION_PERSIST_STEP);
    // Historical reads may observe settlement; reopening an executable task must retain its actual original held allocation.
    if(frame.allocation.state!=='held'||hash(frame.allocation)!==hash(record.allocation))return {state:'manual_required',reason:'BUDGET_NOT_HELD'};
    if([...journal.steps.values()].some(step=>step.kind==='external'&&(step.status==='running'||step.status==='unknown')))return {state:'manual_required',reason:'EXTERNAL_OUTCOME_UNKNOWN'};
    if(journal.status('budget.allocate')!=='completed'||journal.status('agent.bind')!=='completed')return {state:'manual_required',reason:'COMPLETE_PREFIX_REQUIRED'};
    if(!decision||decision.kind!=='external'||decision.status!=='completed'||journal.decision?.state!=='response_recorded')return {state:'manual_required',reason:'RECORDED_COMPLETION_REQUIRED'};
    const completed=captureProjectCommand(Completed,decision.output,'recognition original paid tail decision',1_048_576);if(completed.kind!=='result'||completed.outcome!=='completed')return {state:'manual_required',reason:'RECORDED_COMPLETION_REQUIRED'};
    const execution=record.run.profile.execution,metered=meterModelUsage(completed.modelCall.usage,execution.pricing,true),tokens=completed.usage.tokens??Math.max(execution.reservation.tokens,metered.minimum.tokens),cost=completed.usage.costMicros??Math.max(execution.reservation.costMicros,metered.minimum.costMicros);
    if(tokens>execution.reservation.tokens||cost>execution.reservation.costMicros)return {state:'manual_required',reason:'QUOTE_EXCEEDED'};
    let generated:ReturnType<typeof createAppearanceRecognizedCandidate>;
    try{generated=createAppearanceRecognizedCandidate(record.run.source,completed.output.output,completed.modelCall);}
    catch(problem){if(problem instanceof AppearanceRecognitionError)return {state:'manual_required',reason:'RECORDED_PROPOSAL_INVALID'};throw problem;}
    const candidate=captureAppearanceRecognitionResult(record,generated),reference=record.receipt.reference,resultReference=appearanceRecognitionResultReference(reference,candidate);
    if(frame.candidate&&!persist)fail('actual saved result requires original persist step');
    if(frame.candidate&&resultHash(frame.candidate)!==resultHash(candidate))fail('recorded tail and actual saved result');
    if(persist&&(persist.kind!=='replayable'||!['failed','completed'].includes(persist.status)))return {state:'manual_required',reason:'REPLAYABLE_TAIL_REQUIRED'};
    if(persist&&hash(persist.input)!==hash(resultReference))fail('original paid tail persist input');
    const proof=captureProjectCommand(AppearanceRecognitionTailProofSchema,{reference,taskId:frame.taskId,expectedFence:frame.task.fence,generatedDigest:candidate.digest,completedExternal:{key:'agent.0.decision',fingerprint:decision.fingerprint,outputFingerprint:hash(decision.output)}},'recognition actual paid tail proof',16_384);
    return {state:'known_paid_tail',proof};
  }
  /** Read-only preflight. Does not create the candidate or finish any missing step in storage. */
  async readKnownTail(input:AppearanceRecognitionTaskReference){const reference=this.reference(input);return this.read(reference,(client,frame)=>this.knownTail(client,frame));}
  /** Caller already owns the original task UPDATE lock. No checkout/transaction, current source or model request. */
  async assertResumeInTransaction(client:PoolClient,input:AppearanceRecognitionTailProof,signal:AbortSignal):Promise<void>{
    const proof=captureProjectCommand(AppearanceRecognitionTailProofSchema,input,'recognition supplied-client tail proof',16_384),reference=this.reference(proof.reference);signal.throwIfAborted();
    const frame=await this.execution.observeInTransaction(client,reference,signal),actual=await this.knownTail(client,frame);signal.throwIfAborted();
    if(actual.state!=='known_paid_tail'||hash(actual.proof)!==hash(proof))throw new ProjectApplicationError('CONFLICT','appearance recognition locked original tail changed');
  }
  /** Original result for a human review. Caller owns the transaction; no latest-native or model access. */
  async readForReviewInTransaction(client:PoolClient,input:AppearanceRecognitionTaskReference,signal:AbortSignal){
    const reference=this.reference(input);signal.throwIfAborted();const frame=await this.execution.observeInTransaction(client,reference,signal),journal=await this.journal(client,frame),candidate=frame.candidate;
    if(frame.task.status!=='succeeded'||!candidate)throw new ProjectApplicationError('CONFLICT','appearance recognition completed proposal required for human review');
    const expected={state:'awaiting_review',...appearanceRecognitionResultReference(reference,candidate),sourceCurrent:'not_loaded',budgetCurrent:'not_loaded',nativeEffect:'not_requested',mediaEffect:'not_requested'};
    if(journal.steps.size!==4||[...journal.steps.values()].some(step=>step.status!=='completed')||hash(frame.task.output)!==hash(expected))fail('complete awaiting-review original journal');signal.throwIfAborted();return {record:frame.record,candidate};
  }
  async progress(input:AppearanceRecognitionTaskReference){const reference=this.reference(input);return this.read(reference,async(client,frame)=>{
    const journal=await this.journal(client,frame),candidate=frame.candidate;let workflowResult:'awaiting_review'|'blocked'|null=null;
    if(frame.task.status==='succeeded'){
      if([...journal.steps.values()].some(step=>step.status!=='completed'))fail('successful task has incomplete journal');
      if(candidate){const expected={state:'awaiting_review',...appearanceRecognitionResultReference(reference,candidate),sourceCurrent:'not_loaded',budgetCurrent:'not_loaded',nativeEffect:'not_requested',mediaEffect:'not_requested'};if(journal.steps.size!==4||hash(frame.task.output)!==hash(expected))fail('actual awaiting review workflow result');workflowResult='awaiting_review';}
      else{const output=captureProjectCommand(Blocked,frame.task.output,'recognition blocked workflow output',16384);if(output.runDigest!==reference.runDigest||output.reason===null||journal.steps.has(APPEARANCE_RECOGNITION_PERSIST_STEP))fail('actual blocked workflow result');workflowResult='blocked';}
    }
    const times=await client.query<{at:string}>(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at`);if(times.rows.length!==1)fail('observation clock');const allocation=frame.allocation,body={contractVersion:1,reference,observedAt:times.rows[0]!.at,consistency:'task_locked_journal',source:source(frame),task:{id:frame.taskId,status:frame.task.status,fence:frame.task.fence,attempts:frame.task.attempts,workflowResult},steps:{allocation:journal.status('budget.allocate'),bind:journal.status('agent.bind'),decision:journal.status('agent.0.decision'),persist:journal.status(APPEARANCE_RECOGNITION_PERSIST_STEP)},decision:journal.decision,result:candidate?{generatedDigest:candidate.digest,outputDigest:candidate.outputDigest,observationCount:candidate.output.observations.length,sceneCoverageCount:candidate.output.coverage.length,evidence:'stored_proposal_and_completed_journal',reviewState:'not_loaded',nativeAdoption:'not_loaded'}:null,budget:{state:allocation.state,currency:allocation.budget.currency,reserved:{steps:allocation.budget.maxSteps,tokens:allocation.budget.maxTokens,costMicros:allocation.budget.maxCostMicros},actual:allocation.confirmation?.actual??null,evidence:'actual_ledger_row'},reviewState:'not_loaded',nativeAdoption:'not_loaded'};
    return captureProjectCommand(AppearanceRecognitionProgressSchema,{...body,digest:projectCommandDigest(body,APPEARANCE_RECOGNITION_READ_BYTES-512)},'complete recognition progress',APPEARANCE_RECOGNITION_READ_BYTES-512);
  });}
  async result(input:AppearanceRecognitionResultQuery){const query=captureProjectCommand(AppearanceRecognitionResultQuerySchema,input,'recognition result read selection',16_384),reference=this.reference(query.reference);return this.read(reference,async(_client,frame)=>{
    const candidate=frame.candidate;if(!candidate)throw new ProjectApplicationError('NOT_FOUND','appearance recognition saved result');if(candidate.digest!==query.expectedGeneratedDigest)throw new ProjectApplicationError('CONFLICT','appearance recognition original generated result');
    const m=candidate.model,header={contractVersion:1,reference,generatedDigest:candidate.digest,outputDigest:candidate.outputDigest,source:source(frame),model:{evidence:m.evidence,modelIdentity:m.modelIdentity,callId:m.callId,inputDigest:m.inputDigest,outputDigest:m.outputDigest,usage:m.usage},evidence:'stored_proposal_and_completed_journal',readOnly:true,reviewState:'not_loaded',nativeAdoption:'not_loaded'};
    const {cursor,limit,...selection}=query,binding={kind:'appearance-recognition-result',selection,sourceDigest:candidate.source.digest,contextDigest:candidate.source.contextDigest},offset=cursor?decodeReadCursor(binding,cursor,z.strictObject({offset:count})).offset:0,ctx=candidate.source.context;
    if(query.section==='evidence'){
      const observation=candidate.output.observations.find(row=>row.id===query.observationId),quote=observation?.evidence[query.evidenceIndex],block=quote&&ctx.blocks.find(row=>row.id===quote.blockId),scene=block&&ctx.scenes.find(row=>row.id===block.sceneId);if(!quote||!block||!scene)throw new ProjectApplicationError('NOT_FOUND','appearance recognition exact evidence');const total=block.text.length;if(offset>total||offset===total&&offset!==0||splitPair(block.text,offset))throw new ProjectApplicationError('INVALID_INPUT','appearance recognition text cursor');let end=Math.min(total,offset+(limit??4000));if(splitPair(block.text,end))end--;const {characterIds:_,...sceneHeader}=scene;
      return captureProjectCommand(AppearanceRecognitionResultPageSchema,{...header,section:'evidence',observationId:query.observationId,evidenceIndex:query.evidenceIndex,quote,block:{id:block.id,scene:sceneHeader,source:block.source,speakerId:block.speakerId,lineKind:block.lineKind},total,start:offset,end,text:block.text.slice(offset,end),nextCursor:end<total?encodeReadCursor(binding,{offset:end}):null},'complete recognition source evidence page',APPEARANCE_RECOGNITION_READ_BYTES-512);
    }
    const rows=query.section==='observations'?candidate.output.observations:candidate.output.coverage.map(row=>{const scene=ctx.scenes.find(value=>value.id===row.sceneId);if(!scene)fail('coverage scene');const {characterIds:_,...header}=scene;return {...row,scene:header};});if(offset>rows.length||offset===rows.length&&offset!==0)throw new ProjectApplicationError('INVALID_INPUT','appearance recognition result cursor');let end=Math.min(rows.length,offset+(limit??20));
    for(;;){try{return captureProjectCommand(AppearanceRecognitionResultPageSchema,{...header,section:query.section,items:rows.slice(offset,end),total:rows.length,nextCursor:end<rows.length?encodeReadCursor(binding,{offset:end}):null},'complete recognition result rows',APPEARANCE_RECOGNITION_READ_BYTES-512);}catch(problem){if(problem instanceof ProjectApplicationError&&problem.code==='INPUT_LIMIT'&&end-offset>1){end--;continue;}throw problem;}}
  });}
}
