import {Pool} from 'pg';
import {z} from 'zod';
import {PostgresDurableStore} from '@camery/durable';
import {AnchorCastingPreparationSchema} from '@camery/ir/anchor-casting';
import {AnchorCastingTaskReferenceSchema,ANCHOR_CASTING_WORKFLOW,ANCHOR_CASTING_WORKFLOW_VERSION} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {loadServerConfig} from '../config.js';
import {AnchorCastingWorkerRuntimeSchema,CASTING_WORKER_CONFIG_BYTES,type AnchorCastingWorkerConfig} from './casting-worker-config.js';
import {createAnchorCastingConnections} from './casting-connections.js';
import {LocalCastingReferenceFiles} from './casting-reference-files.js';
import {FfprobeCastingImageProbe} from './casting-image-probe.js';
import {PostgresCastingMedia} from './casting-media.js';
import {PostgresCastingReferences} from './casting-references.js';
import {PostgresCastingExecutionSource} from './casting-execution-source.js';
import {PostgresCastingPermits} from './casting-permits.js';
import {createAnchorCastingWorker} from './casting-worker.js';
import {castingTaskId} from './casting-launch-record.js';
import {CastingMaterializationCommandSchema,CASTING_MATERIALIZATION_COMMAND_BYTES} from '@camery/ir/anchor-casting-materialization';
import {LocalCastingMaterializationFiles} from './casting-materialization-files.js';
import {PostgresCastingMaterializer} from './casting-materialization.js';

export const CastingUnusedPermitCommandSchema=z.strictObject({reference:AnchorCastingTaskReferenceSchema,candidateId:AnchorCastingPreparationSchema.shape.preparationId,expectedFence:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
/** A single owned pool and all concrete adapters. Construction has no query, migration, process spawn or network request. */
export async function createAnchorCastingWorkerRuntime(input:AnchorCastingWorkerConfig){
  const config=captureProjectCommand(AnchorCastingWorkerRuntimeSchema,input,'casting worker complete runtime',CASTING_WORKER_CONFIG_BYTES+16_384),databaseUrl=loadServerConfig({CAMERY_TENANT_ID:config.tenantId,CAMERY_DATABASE_URL:config.databaseUrl}).databaseUrl;
  const connections=createAnchorCastingConnections({deployment:config.deployment,connections:config.connections}),files=new LocalCastingReferenceFiles(config.referenceFiles),probe=new FfprobeCastingImageProbe(config.imageProbe);
  const pool=new Pool({connectionString:databaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});
  pool.on('error',()=>console.error('Casting worker storage connection unavailable'));
  try{
    const journal=new PostgresDurableStore(pool),source=new PostgresCastingExecutionSource(pool),permits=new PostgresCastingPermits(pool,config.tenantId,{pollMs:config.permitPollMs}),media=new PostgresCastingMedia(pool,config.tenantId,probe),references=new PostgresCastingReferences(pool,{tenantId:config.tenantId,connections,media,files}),worker=createAnchorCastingWorker({journal,ports:{source,connections,permits,media,references},limits:config.limits});
    const materializer=new PostgresCastingMaterializer(pool,config.tenantId,new LocalCastingMaterializationFiles(config.referenceFiles));
    const pending=new Set<Promise<unknown>>();let closing=false,closed:Promise<void>|undefined;
    const original=(input:unknown)=>{const reference=captureProjectCommand(AnchorCastingTaskReferenceSchema,input,'casting worker original task',8192);if(reference.tenantId!==config.tenantId)throw new ProjectApplicationError('CONFLICT','casting worker configured tenant');return reference;};
    const storedOriginal=async(reference:ReturnType<typeof original>)=>{
      const taskId=castingTaskId(reference),task=await journal.get({tenantId:config.tenantId,taskId});
      if(!task||task.workflow!==ANCHOR_CASTING_WORKFLOW||task.version!==ANCHOR_CASTING_WORKFLOW_VERSION||task.maxAttempts!==1||projectCommandDigest(task.input,8192)!==projectCommandDigest(reference,8192))throw new ProjectApplicationError('CONFLICT','casting worker actual original task');return task;
    };
    async function invoke<T>(action:()=>Promise<T>):Promise<T>{
      if(closing)throw new ProjectApplicationError('CONFLICT','casting worker already closing');
      const work=Promise.resolve().then(action);pending.add(work);try{return await work;}finally{pending.delete(work);}
    }
    return Object.freeze({
      observeOriginal(input:unknown){const reference=original(input);return invoke(async()=>{const task=await storedOriginal(reference);return {state:'observed' as const,taskId:task.taskId,status:task.status,fence:task.fence,attempts:task.attempts,observedAt:new Date().toISOString(),media:'not_loaded' as const,budget:'not_loaded' as const};});},
      runOriginal(input:unknown){const reference=original(input);return invoke(async()=>{const task=await worker.runOriginal(reference,config.workerId);return {state:task?'task_returned' as const:'not_claimed' as const,taskId:castingTaskId(reference),status:task?.status??null,media:'not_loaded' as const,budget:'not_loaded' as const};});},
      reconcileKnownMonitor(input:unknown){const reference=original(input);return invoke(()=>worker.reconcileKnownMonitor(reference,config.workerId));},
      reconcileKnownArchive(input:unknown){const reference=original(input);return invoke(()=>worker.reconcileKnownArchive(reference,config.workerId));},
      resumeKnownTail(input:unknown){const reference=original(input);return invoke(()=>worker.resumeKnownTail(reference,config.workerId));},
      materialize(input:unknown){
        const command=captureProjectCommand(CastingMaterializationCommandSchema,input,'casting worker selected file command',CASTING_MATERIALIZATION_COMMAND_BYTES);original(command.reference);
        return invoke(async()=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),config.limits.transferTimeoutMs);try{return await materializer.materialize(command,controller.signal);}finally{clearTimeout(timer);}});
      },
      releaseNeverSubmitted(input:unknown){
        const command=captureProjectCommand(CastingUnusedPermitCommandSchema,input,'casting worker unused slot command',16_384),reference=original(command.reference);
        return invoke(async()=>{
          const taskId=castingTaskId(reference);await storedOriginal(reference);
          const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
          try{return await permits.releaseNeverSubmitted({taskId,candidateId:command.candidateId,expectedFence:command.expectedFence,actorId:config.workerId},controller.signal);}finally{clearTimeout(timer);}
        });
      },
      close(){
        if(!closed){closing=true;closed=(async()=>{await Promise.allSettled(pending);try{await pool.end();}catch{throw new ProjectApplicationError('STORAGE_FAILED','casting worker connection shutdown');}})();}return closed;
      }
    });
  }catch{
    try{await pool.end();}catch{throw new ProjectApplicationError('STORAGE_FAILED','casting worker failed construction shutdown');}
    throw new ProjectApplicationError('INVALID_INPUT','casting worker adapter construction');
  }
}
