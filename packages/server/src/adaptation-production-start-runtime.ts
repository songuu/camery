import {Pool} from 'pg';
import {z} from 'zod';
import {Id} from '@camery/script/contracts';
import {PostgresDocumentStore,PostgresScriptStore} from '@camery/ingest/node';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {snapshotEnvironment} from './secret-config.js';
import {loadServerConfig} from './config.js';
import {readProjectDatabaseSecret} from './projects/config.js';
import {PostgresAdaptationProductionStore} from './adaptation-production-store.js';
import type {AdaptationProductionStartOptions} from './adaptation-production-start-options.js';

const prefix='CAMERY_ADAPTATION_PRODUCTION_';
// oxlint-disable-next-line eslint/no-control-regex -- Deployment paths cannot contain control characters.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
const Config=z.strictObject({tenantId:Id,projectId:Id,authorId:Id,databaseFile:Path});
export async function readAdaptationProductionStartConfig(env:Record<string,string|undefined>){
  try{
    const names=['LAUNCH_ENABLED','START_ENABLED','PROJECT_ID','AUTHOR_ID','DATABASE_URL_FILE','DATABASE_URL'],values=snapshotEnvironment(env,['CAMERY_TENANT_ID',...names.map(name=>prefix+name)]),enabled=values[prefix+'LAUNCH_ENABLED']??'0',starts=values[prefix+'START_ENABLED']??'0';
    if(values[prefix+'DATABASE_URL']!==undefined||![enabled,starts].every(value=>value==='0'||value==='1'))throw new Error();
    if(enabled==='0'){if(starts==='1'||['PROJECT_ID','AUTHOR_ID','DATABASE_URL_FILE'].some(name=>values[prefix+name]!==undefined))throw new Error();return null;}
    const input=Config.parse({tenantId:values['CAMERY_TENANT_ID'],projectId:values[prefix+'PROJECT_ID'],authorId:values[prefix+'AUTHOR_ID'],databaseFile:values[prefix+'DATABASE_URL_FILE']});
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:input.tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(input.databaseFile)}).databaseUrl;
    return Object.freeze({tenantId:input.tenantId,projectId:input.projectId,authorId:input.authorId,databaseUrl,startsEnabled:starts==='1'});
  }catch{throw new Error('Invalid adaptation production start configuration');}
}
type DataOptions=Omit<AdaptationProductionStartOptions,'biblePresetFor'|'outlinePresetFor'>;
/** Intent journal writer plus existing source/brief read methods; no task pool, model session or domain run start. */
export function createAdaptationProductionStartRuntime(config:{tenantId:string;projectId:string;authorId:string;databaseUrl:string;startsEnabled:boolean}):{options:DataOptions;close():Promise<void>}{
  const pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:2,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  pool.on('error',()=>console.error('Adaptation production start storage unavailable'));
  const journal=new PostgresAdaptationProductionStore(pool),novels=new PostgresDocumentStore(pool),scripts=new PostgresScriptStore(pool),outlines=new PostgresOutlineStore(pool);let closing:Promise<void>|undefined;
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,projectId:config.projectId,authorId:config.authorId,startsEnabled:config.startsEnabled,
    journal:Object.freeze({read:journal.read.bind(journal),put:journal.put.bind(journal)}),novels:Object.freeze({read:novels.read.bind(novels)}),scripts:Object.freeze({read:scripts.read.bind(scripts)}),outlines:Object.freeze({getBrief:outlines.getBrief.bind(outlines)}),
  }),close:()=>closing??=pool.end()});
}
