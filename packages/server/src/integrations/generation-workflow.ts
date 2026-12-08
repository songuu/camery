import {z} from 'zod';
import {DurableError,type Json,type Lease,type Workflow} from '@camery/durable';
import type {HttpTransport} from '@camery/model-modes';
import {StableId} from '@camery/ir';
import {WorkbenchDraftKeySchema,WorkbenchDraftHashSchema} from '@camery/ir/workbench-author-types';
import {GenerationWorkflowSchema,GenerationProgressSchema,GenerationObservationSchema,GENERATION_JOB_BYTES,type GenerationProgress} from '@camery/ir/integration-generation';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture} from './generation-data.js';
import {generationTaskInput} from './generation-store.js';
import {PostgresGenerationExecutionStore,GENERATION_SUBMISSION_RECEIPT_KEY} from './generation-execution-store.js';
import {ComfyGenerationAdapter,type ComfyGenerationProfile} from './comfy-generation-adapter.js';

const TaskInput=z.strictObject({contractVersion:z.literal(1),projectId:WorkbenchDraftKeySchema,subjectId:WorkbenchDraftKeySchema,generationId:StableId,operationId:StableId,preparationId:StableId,requestDigest:WorkbenchDraftHashSchema});
export const GenerationWorkflowLimitsSchema=z.strictObject({submitTimeoutMs:z.int().min(1000).max(300000),observeTimeoutMs:z.int().min(1000).max(60000),pollIntervalMs:z.int().min(100).max(60000),maximumObservations:z.int().min(1).max(120)});
export type GenerationExecutionFrame=Awaited<ReturnType<PostgresGenerationExecutionStore['load']>>;
type Frame=GenerationExecutionFrame;
export const GenerationCapacityResultSchema=z.discriminatedUnion('state',[z.strictObject({state:z.literal('held')}),z.strictObject({state:z.literal('waiting'),retryAt:z.iso.datetime({precision:3})})]);
export interface GenerationWorkflowPorts{
  readonly store:PostgresGenerationExecutionStore;
  resolve(frame:Frame,signal:AbortSignal):Promise<{profile:ComfyGenerationProfile;transport:HttpTransport}>;
  /** Actual source/input/configuration and budget/concurrency evidence. These ports never submit a provider job themselves. */
  beforeSubmit(frame:Frame,lease:Readonly<Lease>,signal:AbortSignal):Promise<void>;
  beforeObserve(frame:Frame,lease:Readonly<Lease>,remoteId:string,signal:AbortSignal):Promise<void>;
  acquireResources?(frame:Frame,lease:Readonly<Lease>,signal:AbortSignal):Promise<z.infer<typeof GenerationCapacityResultSchema>>;
  releaseResources?(frame:Frame,progress:GenerationProgress,lease:Readonly<Lease>,signal:AbortSignal):Promise<void>;
}
const encoded=(value:unknown):Json=>JSON.parse(JSON.stringify(value)) as Json;
const terminal=(value:GenerationProgress)=>['not_sent','rejected','remote_succeeded','remote_failed'].includes(value.state);
function usableReceipt(value:GenerationProgress):GenerationProgress{if(value.state==='sending'||value.state==='unknown'&&value.remoteId===null)throw new DurableError('GENERATION_SUBMISSION_UNKNOWN','Original submission requires receipt reconciliation');return value;}

/** Registers a handler only. The durable external step and SQL sending marker both precede the single provider call. */
export function createGenerationWorkflow(ports:GenerationWorkflowPorts,descriptorInput:z.infer<typeof GenerationWorkflowSchema>,limitsInput:z.infer<typeof GenerationWorkflowLimitsSchema>):Workflow{
  const descriptor=generationCapture(GenerationWorkflowSchema,descriptorInput,1024),installedLimits=generationCapture(GenerationWorkflowLimitsSchema,limitsInput,2048),store=ports.store,resolve=ports.resolve.bind(ports),beforeSubmit=ports.beforeSubmit.bind(ports),beforeObserve=ports.beforeObserve.bind(ports),acquire=ports.acquireResources?.bind(ports),release=ports.releaseResources?.bind(ports);
  return {name:descriptor.name,version:descriptor.version,async run(raw,context){
    const input=generationCapture(TaskInput,raw,8192),scope={tenantId:context.task.tenantId,projectId:input.projectId,authorId:input.subjectId};
    if(!context.lease||context.lease.tenantId!==context.task.tenantId||context.lease.taskId!==context.task.taskId)throw new DurableError('GENERATION_EXECUTION_LEASE_REQUIRED','Worker must expose its original captured claim');const lease=Object.freeze({...context.lease});
    const frame=await store.load(scope,input.generationId),{job}=frame;
    if(context.task.taskId!==job.plannedTaskId||job.boundTaskId!==null&&job.boundTaskId!==context.task.taskId||!jsonEqual(input,generationTaskInput(job))||!jsonEqual(job.workflow,descriptor))throw new DurableError('GENERATION_TASK_BINDING','Original generation task input, workflow and actual binding differ');
    // Keep polling deadlines and step count stable even when the host installs different defaults between attempts.
    const limits=generationCapture(GenerationWorkflowLimitsSchema,await context.step('generation.configuration',{kind:'replayable',input:encoded(descriptor)},async()=>encoded(installedLimits)),2048);
    if(acquire){let held=false;for(let index=0;index<120;index++){const capacity=generationCapture(GenerationCapacityResultSchema,await context.step('generation.capacity.'+index,{kind:'replayable',input:encoded(input)},async effect=>encoded(await acquire(frame,lease,effect.signal))),1024);if(capacity.state==='held'){held=true;break;}await context.sleepUntil('generation.capacity.wait.'+index,new Date(capacity.retryAt));}if(!held)return encoded({state:'capacity_wait_limit_reached',generationId:job.generationId,mediaState:'not_archived'});}
    const adapter=async(signal:AbortSignal)=>{
      const selected=await resolve(frame,signal);if(typeof selected.transport?.exchange!=='function'||!jsonEqual(selected.profile.binding,frame.prepared.input.connection))throw new DurableError('GENERATION_CONNECTION_BINDING','Original physical connection configuration unavailable');
      return new ComfyGenerationAdapter({exchange:selected.transport.exchange.bind(selected.transport)},selected.profile,{
        async beforeSubmit(_prepared,_operation,active){await beforeSubmit(frame,lease,active);active.throwIfAborted();await store.assertSending(scope,job.generationId,lease);},
        async beforeObserve(_prepared,_operation,remoteId,active){await beforeObserve(frame,lease,remoteId,active);active.throwIfAborted();await store.assertObserving(scope,job.generationId,lease,remoteId);}
      });
    };
    let current=generationCapture(GenerationProgressSchema,await context.step('generation.submit',{kind:'external',input:encoded(input),timeoutMs:limits.submitTimeoutMs},async effect=>{
      const begun=await store.beginSubmission(scope,job.generationId,lease);
      if(!begun.created){
        const original=await store.readEvent(scope,job.generationId,GENERATION_SUBMISSION_RECEIPT_KEY);if(original)return encoded(usableReceipt(original));
        await store.recordSubmission(scope,job.generationId,lease,{kind:'unknown',remoteId:null,reason:'RECOVERY_MISSING_RECEIPT'});throw new DurableError('GENERATION_SUBMISSION_UNKNOWN','Prior sending marker has no proven provider receipt');
      }
      // Resolving a connection can fail before any provider effect. Preserve that fact rather than a fabricated remote failure.
      let connector:ComfyGenerationAdapter;try{connector=await adapter(effect.signal);}catch{const value=await store.recordSubmission(scope,job.generationId,lease,{kind:'not_sent',reason:'CONNECTION_UNAVAILABLE_BEFORE_SUBMISSION'});return encoded(value);}
      const result=await connector.submit(frame.prepared,frame.operation,effect.signal),value=await store.recordSubmission(scope,job.generationId,lease,result);return encoded(usableReceipt(value));
    }),GENERATION_JOB_BYTES);
    if(!jsonEqual(current.scope,scope)||current.generationId!==job.generationId||current.operationId!==job.operationId||current.preparationId!==job.preparationId||current.requestDigest!==job.requestDigest||current.taskId!==job.plannedTaskId)throw new DurableError('GENERATION_SUBMISSION_BINDING','Original durable submission receipt binding differs');
    let maximumObservations=limits.maximumObservations,cancelledObservationWindow=false;
    for(let index=0;index<maximumObservations&&!terminal(current);index++){
      const remoteId=current.remoteId;if(remoteId===null)throw new DurableError('GENERATION_REMOTE_ID_REQUIRED','Observation cannot allocate a replacement remote identity');
      if(index>0)await context.sleepUntil('generation.poll.wait.'+index,new Date(Date.parse(current.updatedAt)+limits.pollIntervalMs));
      const key='generation.observe.'+index,prior=current;
      current=generationCapture(GenerationProgressSchema,await context.step(key,{kind:'replayable',input:encoded({generationId:job.generationId,operationId:job.operationId,requestDigest:job.requestDigest,remoteId,revision:prior.revision}),timeoutMs:limits.observeTimeoutMs},async effect=>{
        const old=await store.readEvent(scope,job.generationId,key);if(old){if(old.remoteId!==remoteId||BigInt(old.revision)!==BigInt(prior.revision)+1n)throw new DurableError('GENERATION_OBSERVATION_BINDING','Original observation event differs');return encoded(old);}
        const connector=await adapter(effect.signal),remote=await connector.observe(frame.prepared,frame.operation,remoteId,effect.signal),observation=generationCapture(GenerationObservationSchema,{remoteId:remote.id,state:remote.state},1024);
        return encoded(await store.recordObservation(scope,job.generationId,lease,key,prior.revision,observation));
      }),GENERATION_JOB_BYTES);
      if(!jsonEqual(current.scope,scope)||current.generationId!==job.generationId||current.operationId!==job.operationId||current.preparationId!==job.preparationId||current.requestDigest!==job.requestDigest||current.taskId!==job.plannedTaskId||current.remoteId!==remoteId||BigInt(current.revision)!==BigInt(prior.revision)+1n)throw new DurableError('GENERATION_OBSERVATION_BINDING','Original durable observation receipt differs');
      // A cancellation cannot erase an already-paid prompt. Append one bounded read-only window on the same task/journal.
      if(index===limits.maximumObservations-1&&!terminal(current)&&await store.continueCancelledObservation(job)){maximumObservations=limits.maximumObservations*2;cancelledObservationWindow=true;}
    }
    if(terminal(current)&&release)await context.step('generation.resources.release',{kind:'replayable',input:encoded(current)},async effect=>{await release(frame,current,lease,effect.signal);return encoded({state:'released',operationId:job.operationId,revision:current.revision});});
    return encoded({state:terminal(current)?current.state:cancelledObservationWindow?'cancelled_observation_limit_reached':'observation_limit_reached',generationId:job.generationId,operationId:job.operationId,requestDigest:job.requestDigest,progressRevision:current.revision,remoteId:current.remoteId,mediaState:'not_archived'});
  }};
}
