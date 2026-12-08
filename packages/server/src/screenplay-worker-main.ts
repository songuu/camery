import {Pool} from 'pg';
import {DurableWorker,PostgresDurableStore} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {PostgresScreenplayStore,PostgresScreenplayGenerationStore,createScreenplayWorkflow} from '@camery/script/screenplay/node';
import {readScreenplayConfig} from './screenplay-config.js';
import {createScreenplayModelRuntime} from './screenplay-runtime.js';
import {PostgresScreenplayCatalog} from './screenplay-catalog.js';
import {createScreenplayHost,createScreenplayWorkerHost} from './screenplay-host.js';
import {releaseResources} from './shutdown.js';
import {readScreenplayProductionConfig} from './screenplay-production-config.js';
import {PostgresScreenplayProductionStore} from './screenplay-production-store.js';
import {createScreenplayProductionHost} from './screenplay-production-host.js';
import {PostgresScreenplayAdoptionSource} from './projects/screenplay-adoption-source.js';
import {PostgresProjectIdentityStore} from './projects/identity-map.js';

const stop=new AbortController(),requestStop=()=>stop.abort();process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
let sourcePool:Pool|undefined,taskPool:Pool|undefined;
try{
  // Invalid/changed producer intent cannot disable recovery of independently persisted original generation tasks.
  const productionConfig=await readScreenplayProductionConfig(process.env).catch(()=>{console.error('Screenplay producer configuration unavailable; original task recovery remains enabled');return null;});
  const config=await readScreenplayConfig(process.env);if(!config)throw new Error('Screenplay worker not configured');
  const model=createScreenplayModelRuntime(config),scope={tenantId:config.tenantId,projectId:config.projectId};
  sourcePool=new Pool({connectionString:config.screenplayDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  taskPool=new Pool({connectionString:config.taskDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  sourcePool.on('error',()=>console.error('Screenplay source connection unavailable'));taskPool.on('error',()=>console.error('Screenplay task connection unavailable'));
  const outline=new PostgresOutlineStore(sourcePool),scripts=new PostgresScreenplayStore(sourcePool,outline),store=new PostgresScreenplayGenerationStore(sourcePool,outline),durable=new PostgresDurableStore(taskPool),worker=new DurableWorker(durable,{leaseMs:15000,runTimeoutMs:(config.text?.timeoutMs??40000)+20000,maxSteps:16});
  // The original workflow owns the one reservation, paid decision and delivery tail, including cached decisions without a provider.
  worker.register(createScreenplayWorkflow({store,ledger:new PostgresBudgetLedger(taskPool),hostFor:createScreenplayWorkerHost(scope,config.authorId),sessionFor:model.sessionFor}));
  let afterRound:((signal:AbortSignal)=>Promise<void>)|undefined;
  if(productionConfig){
    try{
      const production=createScreenplayProductionHost({scope,authorId:config.authorId,seed:productionConfig.seed,journal:new PostgresScreenplayProductionStore(sourcePool),identities:new PostgresProjectIdentityStore(sourcePool),generations:store,scripts,proofs:new PostgresScreenplayAdoptionSource({pool:sourcePool,scripts,outline,generations:store}),presetFor:model.presetFor,hostFor:createScreenplayWorkerHost(scope,config.authorId)}),observations=new Map<string,string>();let errorReported=false,seedObservation:string|undefined;
      afterRound=async signal=>{try{const round=await production.round(signal);if(round.seedStatus!==seedObservation){if(round.seedStatus==='conflict'||round.seedStatus==='unavailable')console.error('Screenplay producer seed '+round.seedStatus+'; persisted batch discovery remains enabled');seedObservation=round.seedStatus;}const result=round.progress;if(!result)return;const next=JSON.stringify({productionId:result.productionId,state:result.state,completedEpisodes:result.completedEpisodes,totalEpisodes:result.totalEpisodes,episode:result.episodes.at(-1)?.number});if(next!==observations.get(result.productionId)){console.log('Screenplay producer observation: '+next);observations.delete(result.productionId);observations.set(result.productionId,next);if(observations.size>100)observations.delete(observations.keys().next().value!);}errorReported=false;}catch{if(!signal.aborted&&!errorReported){console.error('Screenplay producer round paused; original generation tasks retain their identities');errorReported=true;}throw new Error('Screenplay producer advance unavailable');}};
    }catch{console.error('Screenplay producer scope unavailable; original task recovery remains enabled');}
  }
  const result=await createScreenplayHost({scope,authorId:config.authorId,workerId:config.workerId,store,catalog:new PostgresScreenplayCatalog(sourcePool),durable,worker,pollMs:config.pollMs,runsPerRound:config.runsPerRound,...(afterRound?{afterRound}:{})}).run(stop.signal);
  console.log(`Screenplay worker stopped; failed run rounds: ${result.errors}`);
}catch{console.error('Screenplay worker unavailable; check scoped deployment and installed runtime access');process.exitCode=1;}
finally{
  // The host awaits its current runTask before returning; resource release cannot cut off the original task's transaction tail.
  if(!await releaseResources([()=>sourcePool?.end(),()=>taskPool?.end()])){console.error('Screenplay worker shutdown failed');process.exitCode=1;}
  process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);
}
