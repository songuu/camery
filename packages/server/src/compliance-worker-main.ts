import {Pool} from 'pg';
import {DurableWorker,PostgresDurableStore} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {PostgresScreenplayStore} from '@camery/script/screenplay/node';
import {PostgresPrecheckStore,createPrecheckWorkflow} from '@camery/compliance/node';
import {readComplianceConfig} from './compliance-config.js';
import {createComplianceModelRuntime} from './compliance-runtime.js';
import {createComplianceHost,createComplianceWorkerHost,createComplianceWorkerSourceHost} from './compliance-host.js';
import {PostgresEditorialRunCatalog} from './editorial/run-catalog.js';
import {releaseResources} from './shutdown.js';

const stop=new AbortController(),requestStop=()=>stop.abort();process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
let sourcePool:Pool|undefined,taskPool:Pool|undefined;
try{
  const config=await readComplianceConfig(process.env);if(!config)throw new Error('Compliance worker not configured');
  const model=createComplianceModelRuntime(config),scope={tenantId:config.tenantId,projectId:config.projectId};
  sourcePool=new Pool({connectionString:config.complianceDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  taskPool=new Pool({connectionString:config.taskDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  sourcePool.on('error',()=>console.error('Compliance source connection unavailable'));taskPool.on('error',()=>console.error('Compliance task connection unavailable'));
  const outline=new PostgresOutlineStore(sourcePool),scripts=new PostgresScreenplayStore(sourcePool,outline),store=new PostgresPrecheckStore(sourcePool,{outline,scripts},createComplianceWorkerSourceHost),durable=new PostgresDurableStore(taskPool);
  const worker=new DurableWorker(durable,{leaseMs:15000,runTimeoutMs:(config.text?.timeoutMs??40000)+20000,maxSteps:16});
  worker.register(createPrecheckWorkflow({store,ledger:new PostgresBudgetLedger(taskPool),hostFor:createComplianceWorkerHost(scope,config.authorId),sessionFor:model.sessionFor}));
  const result=await createComplianceHost({scope,authorId:config.authorId,workerId:config.workerId,store,catalog:new PostgresEditorialRunCatalog(sourcePool),durable,worker,pollMs:config.pollMs,runsPerRound:config.runsPerRound}).run(stop.signal);
  console.log(`Compliance worker stopped; failed run rounds: ${result.errors}`);
}catch{console.error('Compliance worker unavailable; check scoped deployment and installed runtime access');process.exitCode=1;}
finally{
  // Await the original task before releasing either pool, including paid persistence and settlement tails.
  if(!await releaseResources([()=>sourcePool?.end(),()=>taskPool?.end()])){console.error('Compliance worker shutdown failed');process.exitCode=1;}
  process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);
}
