import {Pool} from 'pg';
import {PostgresDurableStore} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {AppearanceRecognitionTaskReferenceSchema} from '@camery/ir/appearance-recognition-run';
import {loadServerConfig} from '../config.js';
import {explicitPostgresAuthority} from '../postgres-authority.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {AppearanceRecognitionWorkerRuntimeSchema,RECOGNITION_WORKER_CONFIG_BYTES,type AppearanceRecognitionWorkerConfig} from './appearance-recognition-worker-config.js';
import {appearanceRecognitionDigest as hash,appearanceRecognitionTaskId} from './appearance-recognition-record.js';
import {createAppearanceRecognitionModelRuntime} from './appearance-recognition-model-runtime.js';
import {PostgresAppearanceRecognitionExecution} from './appearance-recognition-execution.js';
import {PostgresAppearanceRecognitionRead} from './appearance-recognition-read.js';
import {createAppearanceRecognitionWorker} from './appearance-recognition-worker.js';

/** One owned pool; no queue discovery, new run, budget settlement, DDL or model request on construction. */
export async function createAppearanceRecognitionWorkerRuntime(input:AppearanceRecognitionWorkerConfig){
  const config=captureProjectCommand(AppearanceRecognitionWorkerRuntimeSchema,input,'recognition worker complete runtime',RECOGNITION_WORKER_CONFIG_BYTES+16_384),databaseUrl=loadServerConfig({CAMERY_TENANT_ID:config.tenantId,CAMERY_DATABASE_URL:config.databaseUrl}).databaseUrl;
  explicitPostgresAuthority(databaseUrl);
  const originals=new Set(config.originals.map(reference=>hash(reference))),model=createAppearanceRecognitionModelRuntime({tenantId:config.tenantId,originals:config.originals,models:config.models});
  const pool=new Pool({connectionString:databaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});pool.on('error',()=>console.error('Appearance recognition worker storage unavailable'));
  try{
    const execution=new PostgresAppearanceRecognitionExecution(pool,config.tenantId),reader=new PostgresAppearanceRecognitionRead(pool,config.tenantId),worker=createAppearanceRecognitionWorker({tenantId:config.tenantId,journal:new PostgresDurableStore(pool),execution,recovery:reader,ledger:new PostgresBudgetLedger(pool),sessionFor:model.sessionFor,canExecute:async(reference,signal)=>{signal.throwIfAborted();return reference.tenantId===config.tenantId&&originals.has(hash(reference));}});
    const pending=new Set<Promise<unknown>>();let closing=false,closed:Promise<void>|undefined;
    const original=(input:unknown)=>{const reference=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,input,'recognition explicit original reference',8192);if(reference.tenantId!==config.tenantId||!originals.has(hash(reference)))throw new ProjectApplicationError('CONFLICT','recognition original not installed for this worker');return reference;};
    function invoke<T>(execute:()=>Promise<T>):Promise<T>{
      if(closing)return Promise.reject(new ProjectApplicationError('CONFLICT','recognition worker closing'));
      let promise:Promise<T>;try{promise=Promise.resolve(execute());}catch(problem){return Promise.reject(problem);}pending.add(promise);void promise.then(()=>{pending.delete(promise);},()=>{pending.delete(promise);});return promise;
    }
    return Object.freeze({
      observeOriginal(input:unknown){const reference=original(input);return invoke(()=>reader.progress(reference));},
      resumeKnownTail(input:unknown){const reference=original(input);return invoke(()=>worker.resumeKnownTail(reference,config.workerId));},
      runOriginal(input:unknown){const reference=original(input);return invoke(async()=>{const task=await worker.runOriginal(reference,config.workerId);return {state:task?'task_returned' as const:'not_claimed' as const,taskId:appearanceRecognitionTaskId(reference),status:task?.status??null,result:'not_loaded' as const,budget:'not_loaded' as const};});},
      close(){if(!closed){closing=true;closed=(async()=>{await Promise.allSettled(pending);try{await pool.end();}catch{throw new ProjectApplicationError('STORAGE_FAILED','recognition worker connection shutdown');}})();}return closed;}
    });
  }catch{
    try{await pool.end();}catch{throw new ProjectApplicationError('STORAGE_FAILED','recognition worker failed construction shutdown');}
    throw new ProjectApplicationError('INVALID_INPUT','recognition worker adapter construction');
  }
}
