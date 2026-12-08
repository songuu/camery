import {Pool} from 'pg';
import {PostgresDurableStore} from '@camery/durable';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {PostgresScreenplayStore,PostgresScreenplayGenerationStore} from '@camery/script/screenplay/node';
import {snapshotEnvironment} from './secret-config.js';
import {readScreenplayConfig,type ScreenplayDeploymentConfig} from './screenplay-config.js';
import {createScreenplayModelRuntime} from './screenplay-runtime.js';
import type {ScreenplayLaunchOptions} from './screenplay-launch-options.js';
import {releaseResources} from './shutdown.js';
import {PostgresScreenplayTaskReadStore} from './screenplay-task-read-store.js';
import {PostgresScreenplayCatalog} from './screenplay-catalog.js';
import {PostgresScreenplayProductionStore} from './screenplay-production-store.js';
import {PostgresScreenplayAdoptionSource} from './projects/screenplay-adoption-source.js';

export async function readScreenplayLaunchConfig(env:Record<string,string|undefined>){
  const values=snapshotEnvironment(env,['CAMERY_SCREENPLAY_LAUNCH_ENABLED','CAMERY_SCREENPLAY_START_ENABLED','CAMERY_SCREENPLAY_PRODUCER_READ_ENABLED','CAMERY_SCREENPLAY_PRODUCER_START_ENABLED']),enabled=values['CAMERY_SCREENPLAY_LAUNCH_ENABLED']??'0',starts=values['CAMERY_SCREENPLAY_START_ENABLED']??'0',production=values['CAMERY_SCREENPLAY_PRODUCER_READ_ENABLED']??'0',productionStarts=values['CAMERY_SCREENPLAY_PRODUCER_START_ENABLED']??'0';
  if([enabled,starts,production,productionStarts].some(value=>!['0','1'].includes(value)))throw new Error('Invalid screenplay launch configuration');if(enabled==='0')return null;
  const deployment=await readScreenplayConfig(env);if(!deployment)throw new Error('Screenplay launch requires scoped screenplay deployment');return Object.freeze({...deployment,startsEnabled:starts==='1',productionReadEnabled:production==='1',productionStartsEnabled:productionStarts==='1'});
}
/** Independent source/task pools; constructing the API host never dispatches a task or calls the provider. */
export function createScreenplayLaunchRuntime(config:ScreenplayDeploymentConfig&{startsEnabled:boolean;productionReadEnabled?:boolean;productionStartsEnabled?:boolean}):{options:ScreenplayLaunchOptions;close():Promise<void>}{
  const model=createScreenplayModelRuntime(config);
  const sourcePool=new Pool({connectionString:config.screenplayDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000}),taskPool=new Pool({connectionString:config.taskDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  sourcePool.on('error',()=>console.error('Screenplay launch source unavailable'));taskPool.on('error',()=>console.error('Screenplay launch task journal unavailable'));let closing:Promise<void>|undefined;
  const outline=new PostgresOutlineStore(sourcePool),store=new PostgresScreenplayGenerationStore(sourcePool,outline),source=new PostgresScreenplayStore(sourcePool,outline),productions=new PostgresScreenplayProductionStore(sourcePool);
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,projectId:config.projectId,authorId:config.authorId,startsEnabled:config.startsEnabled,store,source,tasks:new PostgresDurableStore(taskPool),taskEvidence:new PostgresScreenplayTaskReadStore(taskPool),catalog:new PostgresScreenplayCatalog(sourcePool),presetFor:model.presetFor,...(config.productionReadEnabled?{production:{journal:productions,proofs:new PostgresScreenplayAdoptionSource({pool:sourcePool,scripts:source,outline,generations:store})}}:{}),...(config.productionReadEnabled||config.productionStartsEnabled?{productionLaunch:{startsEnabled:config.productionStartsEnabled===true,journal:productions}}:{})}),close:()=>closing??=(async()=>{if(!await releaseResources([()=>sourcePool.end(),()=>taskPool.end()]))throw new Error('Screenplay launch close failed');})()});
}
