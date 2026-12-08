import {Pool} from 'pg';
import {DurableWorker,PostgresDurableStore} from '@camery/durable';
import {PostgresTrendDigestStore} from './trends/repository.js';
import {createTrendDigestWorkflow} from './trends/workflow.js';
import {createTrendDigestHost} from './trends/digest-host.js';
import {readTrendDigestConfig} from './trends/digest-config.js';
import {releaseResources} from './shutdown.js';

const stop=new AbortController(),requestStop=()=>stop.abort();process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
let digestPool:Pool|undefined,taskPool:Pool|undefined;
try{
  const config=await readTrendDigestConfig(process.env);if(!config)throw new Error('Trend digest scheduler not configured');
  digestPool=new Pool({connectionString:config.digestDatabaseUrl,options:'-c search_path=pg_catalog',max:2,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  taskPool=new Pool({connectionString:config.taskDatabaseUrl,options:'-c search_path=pg_catalog',max:3,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  digestPool.on('error',()=>console.error('Trend digest source connection unavailable'));taskPool.on('error',()=>console.error('Trend digest task connection unavailable'));
  const store=new PostgresTrendDigestStore(digestPool),durable=new PostgresDurableStore(taskPool),worker=new DurableWorker(durable,{leaseMs:15000,runTimeoutMs:120000,maxSteps:8});
  worker.register(createTrendDigestWorkflow({publish:store.publish.bind(store),isScheduleEnabled:store.isScheduleEnabled.bind(store)},{enqueue:durable.enqueue.bind(durable)}));
  const host=createTrendDigestHost({tenantId:config.tenantId,workerId:config.workerId,schedule:config.schedule,
    store:{startSchedule:store.startSchedule.bind(store),isScheduleEnabled:store.isScheduleEnabled.bind(store)},durable:{get:durable.get.bind(durable),enqueue:durable.enqueue.bind(durable)},worker,pollMs:config.pollMs,datesPerRound:config.datesPerRound,
    onObservation:value=>{
      if(value.state==='error')console.error(`Trend digest scheduler read/dispatch failed (${value.code}); retaining original date ${value.date}`);
      else if(value.state==='blocked')console.error(`Trend digest scheduler awaiting explicit handling of original ${value.date} task (${value.taskStatus})`);
      else console.log(`Trend digest scheduler ${value.state}; original date ${value.date}; visited ${value.visited}; executed ${value.executed}`);
    }});
  const result=await host.run(stop.signal);console.log(`Trend digest scheduler ${result.reason}; failed rounds ${result.errors}; notification failures ${result.notificationErrors}`);
}catch{console.error('Trend digest scheduler unavailable; check pinned schedule, configured connections and installed tables');process.exitCode=1;}
finally{
  // Stop never disables the stored schedule. Let the current original attempt finish before releasing either pool.
  if(!await releaseResources([()=>digestPool?.end(),()=>taskPool?.end()])){console.error('Trend digest scheduler shutdown failed');process.exitCode=1;}
  process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);
}
