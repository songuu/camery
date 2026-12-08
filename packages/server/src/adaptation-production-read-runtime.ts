import {Pool} from 'pg';
import {z} from 'zod';
import {Id} from '@camery/script/contracts';
import {PostgresBibleStore} from '@camery/bible/node';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {loadServerConfig} from './config.js';
import {snapshotEnvironment} from './secret-config.js';
import {readProjectDatabaseSecret} from './projects/config.js';
import {PostgresAdaptationProductionStore} from './adaptation-production-store.js';
import type {AdaptationProductionReadOptions} from './adaptation-production-read-options.js';

const prefix='CAMERY_ADAPTATION_PRODUCTION_READER_';
// oxlint-disable-next-line eslint/no-control-regex -- Deployment paths cannot contain controls.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
const Config=z.strictObject({tenantId:Id,projectId:Id,databaseFile:Path});
export async function readAdaptationProductionReadConfig(env:Record<string,string|undefined>){
  try{
    const names=['ENABLED','PROJECT_ID','DATABASE_URL_FILE','DATABASE_URL'],values=snapshotEnvironment(env,['CAMERY_TENANT_ID',...names.map(name=>prefix+name)]),enabled=values[prefix+'ENABLED']??'0';
    if(values[prefix+'DATABASE_URL']!==undefined||!['0','1'].includes(enabled))throw new Error();
    if(enabled==='0'){if(names.some(name=>name!=='ENABLED'&&values[prefix+name]!==undefined))throw new Error();return null;}
    const config=Config.parse({tenantId:values['CAMERY_TENANT_ID'],projectId:values[prefix+'PROJECT_ID'],databaseFile:values[prefix+'DATABASE_URL_FILE']});
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:config.tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(config.databaseFile)}).databaseUrl;
    return Object.freeze({tenantId:config.tenantId,projectId:config.projectId,databaseUrl});
  }catch{throw new Error('Invalid adaptation production reader configuration');}
}
/** Instantiates only bound read methods. No producer flag, seed, model token, installation or write capability. */
export function createAdaptationProductionReadRuntime(config:{tenantId:string;projectId:string;databaseUrl:string}):{options:AdaptationProductionReadOptions;close():Promise<void>}{
  const pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:2,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  pool.on('error',()=>console.error('Adaptation production reader storage unavailable'));
  const journal=new PostgresAdaptationProductionStore(pool),bible=new PostgresBibleStore(pool),outlines=new PostgresOutlineStore(pool);let closing:Promise<void>|undefined;
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,projectId:config.projectId,
    journal:Object.freeze({read:journal.read.bind(journal),list:journal.list.bind(journal)}),
    bible:Object.freeze({read:bible.read.bind(bible),isCurrent:bible.isCurrent.bind(bible)}),
    outlines:Object.freeze({read:outlines.read.bind(outlines),getBrief:outlines.getBrief.bind(outlines)}),
  }),close:()=>closing??=pool.end()});
}
