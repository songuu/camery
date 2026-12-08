import {Pool} from 'pg';
import {PostgresBibleStore,verifyBibleRuntimeRole} from '@camery/bible/node';
import {PostgresOutlineStore,verifyOutlineRuntimeRole} from '@camery/script/outline/node';
import {readAdaptationProductionConfig} from './adaptation-production-config.js';
import {createAdaptationProductionHost} from './adaptation-production-host.js';
import {PostgresAdaptationProductionStore} from './adaptation-production-store.js';
import {readBibleConfig} from './bible-config.js';
import {readOutlineConfig} from './outline-config.js';
import {createBibleModelRuntime} from './bible-runtime.js';
import {createOutlineModelRuntime} from './outline-runtime.js';
import {snapshotEnvironment} from './secret-config.js';
import {releaseResources} from './shutdown.js';

const stop=new AbortController(),requestStop=()=>stop.abort();process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
let journalPool:Pool|undefined,biblePool:Pool|undefined,outlinePool:Pool|undefined;
try{
  const enabled=snapshotEnvironment(process.env,['CAMERY_ADAPTATION_PRODUCER_ENABLED'])['CAMERY_ADAPTATION_PRODUCER_ENABLED'];
  // Enabled readers capture their declared environments synchronously before any secret-file await.
  // Disabled startup never reads the domain workers' configuration or opens database connections.
  const [config,bibleConfig,outlineConfig]=enabled==='1'
    ?await Promise.all([readAdaptationProductionConfig(process.env),readBibleConfig(process.env),readOutlineConfig(process.env)])
    :[await readAdaptationProductionConfig(process.env),null,null] as const;
  if(config&&!stop.signal.aborted){
    if(!bibleConfig||!outlineConfig||bibleConfig.tenantId!==config.tenantId||outlineConfig.tenantId!==config.tenantId||bibleConfig.projectId!==config.projectId||outlineConfig.projectId!==config.projectId)throw new Error('Scoped adaptation stores unavailable');
    const urls=[config.journalDatabaseUrl,bibleConfig.bibleDatabaseUrl,outlineConfig.outlineDatabaseUrl].map(value=>new URL(value));
    const database=(url:URL)=>JSON.stringify([url.hostname,url.port||'5432',url.pathname]);
    if(urls.some(url=>!url.username||database(url)!==database(urls[0]!))||new Set(urls.map(url=>url.username)).size!==3)throw new Error('Scoped adaptation database bindings unavailable');
    const pool=(connectionString:string)=>new Pool({connectionString,options:'-c search_path=pg_catalog',max:2,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
    journalPool=pool(config.journalDatabaseUrl);biblePool=pool(bibleConfig.bibleDatabaseUrl);outlinePool=pool(outlineConfig.outlineDatabaseUrl);
    journalPool.on('error',()=>console.error('Adaptation producer journal unavailable'));
    biblePool.on('error',()=>console.error('Adaptation producer Bible storage unavailable'));
    outlinePool.on('error',()=>console.error('Adaptation producer outline storage unavailable'));
    // Preserve the original domain role boundaries. The journal uses its own installer-provisioned identity.
    await verifyBibleRuntimeRole(biblePool);await verifyOutlineRuntimeRole(outlinePool);
    const bibleModel=createBibleModelRuntime(bibleConfig),outlineModel=createOutlineModelRuntime(outlineConfig),observations=new Map<string,string>();
    let seedObservation:string|undefined;
    const host=createAdaptationProductionHost({scope:{tenantId:config.tenantId,projectId:config.projectId},authorId:config.authorId,
      seed:config.seed,seedUnavailable:config.seedUnavailable,pollMs:config.pollMs,
      journal:new PostgresAdaptationProductionStore(journalPool),bible:new PostgresBibleStore(biblePool),outlines:new PostgresOutlineStore(outlinePool),biblePresetFor:bibleModel.presetFor,outlinePresetFor:outlineModel.presetFor,
      onObservation:round=>{
        if(round.seedStatus!==seedObservation){
          if(round.seedStatus==='conflict'||round.seedStatus==='unavailable')console.error('Adaptation producer seed '+round.seedStatus+'; persisted batch discovery remains enabled');
          seedObservation=round.seedStatus;
        }
        const progress=round.progress;if(!progress)return;
        const next=JSON.stringify({productionId:progress.productionId,state:progress.state,sourceCurrent:progress.sourceCurrent,briefCurrent:progress.briefCurrent});
        if(observations.get(progress.productionId)!==next){
          console.log('Adaptation producer observation: '+next);observations.delete(progress.productionId);observations.set(progress.productionId,next);
          if(observations.size>100)observations.delete(observations.keys().next().value!);
        }
      },onRoundUnavailable:()=>console.error('Adaptation producer round paused; original runs retain their identities and independent workers continue recovery'),
    });
    const result=await host.run(stop.signal);
    console.log(`Adaptation producer stopped; failed batch rounds: ${result.errors}; notification failures: ${result.notificationErrors}`);
  }else if(!config){console.log('Adaptation producer disabled');}
}catch{console.error('Adaptation producer unavailable; check explicit deployment and installed storage access');process.exitCode=1;}
finally{
  // A stop waits for the original start transaction to return before any pool is closed.
  if(!await releaseResources([()=>journalPool?.end(),()=>biblePool?.end(),()=>outlinePool?.end()])){console.error('Adaptation producer shutdown failed');process.exitCode=1;}
  process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);
}
