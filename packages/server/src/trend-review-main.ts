import {Pool} from 'pg';
import {AccessError,AccessService} from '@camery/access';
import {PostgresSessionStore,verifyRuntimeRole} from '@camery/access/node';
import {PostgresDurableStore} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {createProjectRuntime} from './projects/runtime.js';
import {createSharedCandidateRuntime} from './projects/shared-candidate-runtime.js';
import {NativeTrendApplication} from './trends/native-application.js';
import {CandidateTrendApplication} from './trends/candidate-application.js';
import {PostgresTrendDigestStore} from './trends/repository.js';
import {PostgresTrendReviewArchive} from './trends/review-archive.js';
import {createTrendReviewRuntime,type TrendReviewRuntimeOptions} from './trends/review-runtime.js';
import {createTrendReviewRegistryHost} from './trends/review-registry-host.js';
import {PostgresTrendReviewTaskRegistry} from './trends/review-task-registry.js';
import {exportTrendReviewRun} from './trends/review-delivery.js';
import {readTrendReviewWorkerConfig} from './trends/review-worker-config.js';
import {createTrendReviewModel} from './trends/review-model.js';
import {TrendsError} from './trends/contracts.js';
import {releaseResources} from './shutdown.js';

const stop=new AbortController(),requestStop=()=>stop.abort();process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
let accessPool:Pool|undefined,trendsPool:Pool|undefined,taskPool:Pool|undefined;
let projects:Awaited<ReturnType<typeof createProjectRuntime>>|undefined,candidates:Awaited<ReturnType<typeof createSharedCandidateRuntime>>|undefined;
try{
  const config=await readTrendReviewWorkerConfig(process.env);if(!config)throw new Error('Trend review worker not configured');
  const poolFor=(connectionString:string,label:string,max:number)=>{const pool=new Pool({connectionString,options:'-c search_path=pg_catalog',max,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});pool.on('error',()=>console.error(`Trend review ${label} connection unavailable`));return pool;};
  accessPool=poolFor(config.accessDatabaseUrl,'session',2);trendsPool=poolFor(config.trendsDatabaseUrl,'archive',3);taskPool=poolFor(config.taskDatabaseUrl,'task',4);
  await verifyRuntimeRole(accessPool);
  projects=await createProjectRuntime(config.projects);if(config.candidates)candidates=await createSharedCandidateRuntime(config.candidates);
  const access=new AccessService({tenantId:config.tenantId,store:new PostgresSessionStore(accessPool)}),durable=new PostgresDurableStore(taskPool),trends=new PostgresTrendDigestStore(trendsPool),archive=new PostgresTrendReviewArchive(trendsPool);
  const analysis={differentiateBatch:trends.differentiateBatch.bind(trends)},native=new NativeTrendApplication({tenantId:config.tenantId,identities:projects.options.identities,reads:projects.options.reads,trends:analysis});
  const candidate=candidates?new CandidateTrendApplication({tenantId:config.tenantId,candidates:candidates.application,trends:analysis}):{analyze:async()=>{throw new TrendsError('NOT_FOUND','trend candidate reader not configured');}};
  const runtimeOptions:Omit<TrendReviewRuntimeOptions,'manifest'|'modelFor'>={workerId:config.workerId,durable,ledger:new PostgresBudgetLedger(taskPool),archive,native,candidate,pollMs:config.pollMs,tasksPerRound:config.tasksPerRound,runTimeoutMs:config.runTimeoutMs,
    async resolveSubject(context){
      context.signal.throwIfAborted();if(context.tenantId!==config.tenantId||context.projectId!==config.manifest.projectId)throw new AccessError('FORBIDDEN');
      const subject=await access.authenticate(`Bearer ${config.accessToken}`);context.signal.throwIfAborted();if(subject.userId!==config.manifest.subjectId)throw new AccessError('FORBIDDEN');return subject;
    },
    onObservation:value=>{if(value.state==='error')console.error(`Trend review original task ${value.taskId} unavailable (${value.code})`);else console.log(`Trend review original task ${value.taskId}: ${value.state}; task ${value.taskStatus}; review ${value.reviewState??'not_loaded'}`);}};
  const host=config.registryEnabled?createTrendReviewRegistryHost({scope:{tenantId:config.tenantId,projectId:config.manifest.projectId,subjectId:config.manifest.subjectId},registry:new PostgresTrendReviewTaskRegistry(trendsPool),seeds:config.manifest,pollMs:config.pollMs,tasksPerRound:config.tasksPerRound,
    deliveryFor:record=>exportTrendReviewRun({journal:durable,archive},{tenantId:record.tenantId,projectId:record.projectId,subjectId:record.subjectId,taskId:record.entry.taskId}),
    runtimeFor:record=>{
      const source=record.entry.command.analysis;
      if(source.mode==='candidate'&&(!candidates||source.sourceKind==='outline'&&!config.candidates?.outlineAdoptionDatabaseUrl||source.sourceKind==='screenplay'&&!config.candidates?.screenplayAdoptionDatabaseUrl))throw new TrendsError('CONFIG_CONFLICT','discovered trend review source reader unavailable');
      if(record.entry.plan.taskBudget.currency!==config.text.currency)throw new TrendsError('CONFIG_CONFLICT','discovered trend review model currency');
      const manifest={tenantId:record.tenantId,projectId:record.projectId,subjectId:record.subjectId,entries:[record.entry]};
      return createTrendReviewRuntime({...runtimeOptions,manifest,modelFor:createTrendReviewModel({manifest,text:config.text})});
    },onFailure:value=>console.error(`Trend review registry ${value.operation} unavailable (${value.code}); task ${value.taskId??'not_loaded'}`)}):createTrendReviewRuntime({...runtimeOptions,manifest:config.manifest,modelFor:createTrendReviewModel(config)});
  const result=await host.run(stop.signal);console.log(`Trend review worker ${result.reason}; failed observations ${result.errors}; notification failures ${result.notificationErrors}`);
}catch{console.error('Trend review worker unavailable; check original manifest, existing session, model and installed source runtimes');process.exitCode=1;}
finally{
  // Wait for the original attempt to return before releasing pools; shutdown never cancels, reconciles or settles a task.
  if(!await releaseResources([()=>candidates?.close(),()=>projects?.close(),()=>accessPool?.end(),()=>trendsPool?.end(),()=>taskPool?.end()])){console.error('Trend review worker shutdown failed');process.exitCode=1;}
  process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);
}
