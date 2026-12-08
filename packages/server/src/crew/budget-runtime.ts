import {Pool} from 'pg';
import {PostgresBudgetReadStore} from '@camery/agents/node';
import {readRuntimeConfig,snapshotEnvironment} from '../secret-config.js';
import type {CrewBudgetOptions} from './budget-application.js';

export async function readCrewBudgetConfig(env:Record<string,string|undefined>){
  const values=snapshotEnvironment(env,['CAMERY_TENANT_ID','CAMERY_CREW_BUDGET_READER_ENABLED','CAMERY_CREW_BUDGET_DATABASE_URL','CAMERY_CREW_BUDGET_DATABASE_URL_FILE']);
  const enabled=values['CAMERY_CREW_BUDGET_READER_ENABLED']??'0';if(enabled==='0')return null;if(enabled!=='1')throw new Error('Invalid crew budget reader configuration');
  const config=await readRuntimeConfig({CAMERY_TENANT_ID:values['CAMERY_TENANT_ID'],CAMERY_DATABASE_URL:values['CAMERY_CREW_BUDGET_DATABASE_URL'],CAMERY_DATABASE_URL_FILE:values['CAMERY_CREW_BUDGET_DATABASE_URL_FILE']});
  return Object.freeze({tenantId:config.tenantId,databaseUrl:config.databaseUrl});
}
/** Read-only ledger access is independent from collaboration and its Agent registry/content directory. */
export function createCrewBudgetRuntime(config:{tenantId:string;databaseUrl:string}):{options:CrewBudgetOptions;close():Promise<void>}{
  const pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:15000,statement_timeout:15000});
  pool.on('error',()=>console.error('Crew budget reader unavailable'));let closing:Promise<void>|undefined;
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,reads:new PostgresBudgetReadStore(pool)}),close:()=>closing??=pool.end()});
}
