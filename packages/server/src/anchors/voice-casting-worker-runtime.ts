import {Pool} from 'pg';
import {z} from 'zod';
import {PostgresDurableStore} from '@camery/durable';
import {VoiceCastingPreparationSchema} from '@camery/ir/voice-casting';
import {VoiceCastingTaskReferenceSchema,VOICE_CASTING_WORKFLOW,VOICE_CASTING_WORKFLOW_VERSION} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {loadServerConfig} from '../config.js';
import {VoiceCastingWorkerRuntimeSchema,VOICE_CASTING_WORKER_CONFIG_BYTES,type VoiceCastingWorkerConfig} from './voice-casting-worker-config.js';
import {createVoiceCastingConnections} from './voice-casting-connections.js';
import {LocalVoiceCastingReferenceFiles} from './voice-casting-reference-files.js';
import {LocalVoiceCastingInputFiles} from './voice-casting-input-files.js';
import {PostgresVoiceCastingMedia} from './voice-casting-media.js';
import {PostgresVoiceCastingReferences} from './voice-casting-references.js';
import {PostgresVoiceCastingExecutionSource} from './voice-casting-execution-source.js';
import {PostgresVoiceCastingPermits} from './voice-casting-permits.js';
import {createVoiceCastingWorker} from './voice-casting-worker.js';
import {voiceCastingTaskId} from './voice-casting-launch-record.js';
import {VoiceCastingMaterializationCommandSchema,VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES} from '@camery/ir/voice-casting-materialization';
import {LocalVoiceCastingMaterializationFiles} from './voice-casting-materialization-files.js';
import {PostgresVoiceCastingMaterializer} from './voice-casting-materialization.js';

export const VoiceCastingUnusedPermitCommandSchema=z.strictObject({reference:VoiceCastingTaskReferenceSchema,candidateId:VoiceCastingPreparationSchema.shape.preparationId,expectedFence:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
/** One lazy pool and all concrete adapters. No SQL, DDL, process, file or provider operation on construction. */
export async function createVoiceCastingWorkerRuntime(input:VoiceCastingWorkerConfig){
  const config=captureProjectCommand(VoiceCastingWorkerRuntimeSchema,input,'voice worker complete runtime',VOICE_CASTING_WORKER_CONFIG_BYTES+16_384),databaseUrl=loadServerConfig({CAMERY_TENANT_ID:config.tenantId,CAMERY_DATABASE_URL:config.databaseUrl}).databaseUrl,connections=createVoiceCastingConnections({deployment:config.deployment,connections:config.connections}),files=new LocalVoiceCastingReferenceFiles(config.referenceFiles),inputs=new LocalVoiceCastingInputFiles(config.inputFiles);
  const pool=new Pool({connectionString:databaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});pool.on('error',()=>console.error('Voice worker storage connection unavailable'));
  try{
    const journal=new PostgresDurableStore(pool),source=new PostgresVoiceCastingExecutionSource(pool,config.tenantId),permits=new PostgresVoiceCastingPermits(pool,config.tenantId,{pollMs:config.permitPollMs}),media=new PostgresVoiceCastingMedia(pool,config.tenantId),references=new PostgresVoiceCastingReferences(pool,{tenantId:config.tenantId,connections,files,inputs}),worker=createVoiceCastingWorker({tenantId:config.tenantId,journal,ports:{source,connections,permits,media,references},limits:config.limits});
    const pending=new Set<Promise<unknown>>();let closing=false,closed:Promise<void>|null=null;
    const materializer=new PostgresVoiceCastingMaterializer(pool,config.tenantId,new LocalVoiceCastingMaterializationFiles(config.referenceFiles));
    function invoke<Result>(execute:()=>Promise<Result>):Promise<Result>{
      if(closing)return Promise.reject(new ProjectApplicationError('STORAGE_FAILED','voice worker is closing'));
      let accept!:(value:Result|PromiseLike<Result>)=>void,decline!:(reason:unknown)=>void;const accepted=new Promise<Result>((resolve,reject)=>{accept=resolve;decline=reject;});pending.add(accepted);void accepted.then(()=>pending.delete(accepted),()=>pending.delete(accepted));
      // Register before executing any callback; close drains the entire already accepted operation.
      try{Promise.resolve(execute()).then(accept,decline);}catch(problem){decline(problem);}return accepted;
    }
    function original(input:unknown){const reference=captureProjectCommand(VoiceCastingTaskReferenceSchema,input,'voice worker original invocation',8192);if(reference.tenantId!==config.tenantId)throw new ProjectApplicationError('NOT_FOUND','voice worker installed tenant');return reference;}
    async function storedOriginal(reference:ReturnType<typeof original>){const taskId=voiceCastingTaskId(reference),task=await journal.get({tenantId:config.tenantId,taskId});if(!task||task.workflow!==VOICE_CASTING_WORKFLOW||task.version!==VOICE_CASTING_WORKFLOW_VERSION||task.maxAttempts!==1||projectCommandDigest(task.input,8192)!==projectCommandDigest(reference,8192))throw new ProjectApplicationError('CONFLICT','voice actual original task');return task;}
    return Object.freeze({
      observeOriginal(input:unknown){const reference=original(input);return invoke(async()=>{const task=await storedOriginal(reference);return {state:'task_observed' as const,taskId:voiceCastingTaskId(reference),status:task.status,attempts:task.attempts,fence:task.fence,media:'not_loaded' as const,budget:'not_loaded' as const};});},
      runOriginal(input:unknown){const reference=original(input);return invoke(async()=>{const task=await worker.runOriginal(reference,config.workerId);return {state:task?'task_returned' as const:'not_claimed' as const,taskId:voiceCastingTaskId(reference),status:task?.status??null,media:'not_loaded' as const,budget:'not_loaded' as const};});},
      reconcileKnownMonitor(input:unknown){const reference=original(input);return invoke(()=>worker.reconcileKnownMonitor(reference,config.workerId));},
      reconcileKnownArchive(input:unknown){const reference=original(input);return invoke(()=>worker.reconcileKnownArchive(reference,config.workerId));},
      resumeKnownTail(input:unknown){const reference=original(input);return invoke(()=>worker.resumeKnownTail(reference,config.workerId));},
      materialize(input:unknown){const command=captureProjectCommand(VoiceCastingMaterializationCommandSchema,input,'voice worker selected file command',VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES),reference=original(command.reference);return invoke(async()=>{await storedOriginal(reference);const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),config.limits.transferTimeoutMs);try{return await materializer.materialize(command,controller.signal);}finally{clearTimeout(timer);}});},
      releaseNeverSubmitted(input:unknown){const command=captureProjectCommand(VoiceCastingUnusedPermitCommandSchema,input,'voice worker unused slot command',16_384),reference=original(command.reference);return invoke(async()=>{await storedOriginal(reference);const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);try{return await permits.releaseNeverSubmitted({taskId:voiceCastingTaskId(reference),candidateId:command.candidateId,expectedFence:command.expectedFence,actorId:config.workerId},controller.signal);}finally{clearTimeout(timer);}});},
      close(){if(!closed){closing=true;closed=(async()=>{await Promise.allSettled(pending);try{await pool.end();}catch{throw new ProjectApplicationError('STORAGE_FAILED','voice worker connection shutdown');}})();}return closed;}
    });
  }catch{try{await pool.end();}catch{throw new ProjectApplicationError('STORAGE_FAILED','voice worker failed construction shutdown');}throw new ProjectApplicationError('INVALID_INPUT','voice worker adapter construction');}
}
