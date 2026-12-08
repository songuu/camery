import {Pool} from 'pg';
import {DurableWorker,PostgresDurableStore} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {PostgresScreenplayStore,PostgresScreenplayGenerationStore} from '@camery/script/screenplay/node';
import {PostgresQualityStore,createQualityWorkflow} from '@camery/script/quality/node';
import {readQualityConfig} from './quality-config.js';
import {createQualityModelRuntime} from './quality-runtime.js';
import {PostgresEditorialRunCatalog} from './editorial/run-catalog.js';
import {PostgresQualityStageCoverage} from './quality-catalog.js';
import {createQualityHost,createQualityWorkerHost} from './quality-host.js';
import {releaseResources} from './shutdown.js';

const stop=new AbortController(),requestStop=()=>stop.abort();process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
let sourcePool:Pool|undefined,taskPool:Pool|undefined;
try{
  const config=await readQualityConfig(process.env);if(!config)throw new Error('Quality worker not configured');
  const model=createQualityModelRuntime(config),scope={tenantId:config.tenantId,projectId:config.projectId};
  sourcePool=new Pool({connectionString:config.qualityDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  taskPool=new Pool({connectionString:config.taskDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  sourcePool.on('error',()=>console.error('Quality source connection unavailable'));taskPool.on('error',()=>console.error('Quality task connection unavailable'));
  const outline=new PostgresOutlineStore(sourcePool),scripts=new PostgresScreenplayStore(sourcePool,outline),generations=new PostgresScreenplayGenerationStore(sourcePool,outline),store=new PostgresQualityStore(sourcePool,{outline,scripts,generations});
  const timeout=Math.max(40000,...Object.values(config.texts).map(text=>text?.timeoutMs??0));
  const durable=new PostgresDurableStore(taskPool),worker=new DurableWorker(durable,{leaseMs:15000,runTimeoutMs:timeout+20000,maxSteps:16});
  worker.register(createQualityWorkflow({store,ledger:new PostgresBudgetLedger(taskPool),hostFor:createQualityWorkerHost(scope,config.authorId),sessionFor:model.sessionFor}));
  const result=await createQualityHost({scope,authorId:config.authorId,workerId:config.workerId,store,catalog:new PostgresEditorialRunCatalog(sourcePool),coverage:new PostgresQualityStageCoverage(sourcePool),durable,worker,pollMs:config.pollMs,runsPerRound:config.runsPerRound,batchesPerRound:config.batchesPerRound}).run(stop.signal);
  console.log(`Quality worker stopped; failed run rounds: ${result.errors}`);
}catch{console.error('Quality worker unavailable; check scoped reviewer deployment and installed runtime access');process.exitCode=1;}
finally{
  // run() awaits the current original task; pool release cannot cut off its paid persistence/settlement tail.
  if(!await releaseResources([()=>sourcePool?.end(),()=>taskPool?.end()])){console.error('Quality worker shutdown failed');process.exitCode=1;}
  process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);
}
