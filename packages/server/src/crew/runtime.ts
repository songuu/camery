import {Pool} from 'pg';
import type {AgentRegistry} from '@camery/agents';
import path from 'node:path';
import {PostgresCollaborationStore} from '@camery/agents/node';
import {readRuntimeConfig,snapshotEnvironment} from '../secret-config.js';
import {PostgresCrewReadStore} from './read-store.js';
import {PostgresCrewQuestionRecordStore} from './question-record-store.js';
import {PostgresCrewIssueReadStore} from './issues-store.js';
import type {CrewOptions} from './contracts.js';
import {qualityBlackboardAgentDefinition} from '@camery/script/quality/node';

export async function readCrewConfig(env:Record<string,string|undefined>){
  const values=snapshotEnvironment(env,['CAMERY_TENANT_ID','CAMERY_CREW_ENABLED','CAMERY_CREW_DATABASE_URL','CAMERY_CREW_DATABASE_URL_FILE','CAMERY_CREW_CONTENT_DIRECTORY']);
  const enabled=values['CAMERY_CREW_ENABLED']??'0';if(enabled==='0')return null;if(enabled!=='1')throw new Error('Invalid crew configuration');
  const contentDirectory=values['CAMERY_CREW_CONTENT_DIRECTORY'];if(!contentDirectory||!path.isAbsolute(contentDirectory))throw new Error('Crew content directory required');
  const config=await readRuntimeConfig({CAMERY_TENANT_ID:values['CAMERY_TENANT_ID'],CAMERY_DATABASE_URL:values['CAMERY_CREW_DATABASE_URL'],CAMERY_DATABASE_URL_FILE:values['CAMERY_CREW_DATABASE_URL_FILE']});
  return Object.freeze({tenantId:config.tenantId,databaseUrl:config.databaseUrl,contentDirectory});
}
/** Uses already installed collaboration tables. No task creation, dispatch, grants or migration during startup. */
export function createCrewRuntime(config:{tenantId:string;databaseUrl:string},agents:AgentRegistry):{options:CrewOptions;close():Promise<void>}{
  // Resolve only the exact native logical anchor pin; unknown or conflicting definitions remain rejected.
  agents.register(qualityBlackboardAgentDefinition());
  const pool=new Pool({connectionString:config.databaseUrl,max:4,connectionTimeoutMillis:5000,query_timeout:15000,statement_timeout:15000});
  pool.on('error',()=>console.error('Crew database connection unavailable'));let closing:Promise<void>|undefined;
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,reads:new PostgresCrewReadStore(pool,agents),collaboration:new PostgresCollaborationStore(pool,agents),questionRecords:new PostgresCrewQuestionRecordStore(pool),issues:new PostgresCrewIssueReadStore(pool)}),close:()=>closing??=pool.end()});
}
