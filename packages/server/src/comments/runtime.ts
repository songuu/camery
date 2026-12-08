import {Pool} from 'pg';
import {readRuntimeConfig,snapshotEnvironment} from '../secret-config.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {PostgresLineCommentStore} from './repository.js';
import type {LineCommentsHttpOptions} from './http-application.js';

export async function readLineCommentsConfig(env:Record<string,string|undefined>){
  const values=snapshotEnvironment(env,['CAMERY_TENANT_ID','CAMERY_COMMENTS_ENABLED','CAMERY_COMMENTS_WRITES_ENABLED','CAMERY_COMMENTS_DATABASE_URL','CAMERY_COMMENTS_DATABASE_URL_FILE']);
  const enabled=values['CAMERY_COMMENTS_ENABLED']??'0';if(enabled==='0')return null;if(enabled!=='1')throw new Error('Invalid line comments configuration');
  const writes=values['CAMERY_COMMENTS_WRITES_ENABLED']??'0';if(writes!=='0'&&writes!=='1')throw new Error('Invalid line comments writes configuration');
  const config=await readRuntimeConfig({CAMERY_TENANT_ID:values['CAMERY_TENANT_ID'],CAMERY_DATABASE_URL:values['CAMERY_COMMENTS_DATABASE_URL'],CAMERY_DATABASE_URL_FILE:values['CAMERY_COMMENTS_DATABASE_URL_FILE']});
  return Object.freeze({tenantId:config.tenantId,databaseUrl:config.databaseUrl,writesEnabled:writes==='1'});
}
/** Uses installed comment tables and the current ProjectHost. Startup never installs schemas or grants. */
export function createLineCommentsRuntime(config:{tenantId:string;databaseUrl:string;writesEnabled:boolean},projects:ProjectApplicationOptions):{options:LineCommentsHttpOptions;close():Promise<void>}{
  if(projects.tenantId!==config.tenantId)throw new Error('Line comments project tenant mismatch');
  const pool=new Pool({connectionString:config.databaseUrl,max:4,connectionTimeoutMillis:5000,query_timeout:15000,statement_timeout:15000});
  pool.on('error',()=>console.error('Line comments database connection unavailable'));let closing:Promise<void>|undefined;
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,writesEnabled:config.writesEnabled,identities:projects.identities,reads:projects.reads,store:new PostgresLineCommentStore(pool)}),close:()=>closing??=pool.end()});
}
