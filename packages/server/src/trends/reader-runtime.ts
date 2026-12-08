import {Pool} from 'pg';
import {PostgresDurableStore} from '@camery/durable';
import {snapshotEnvironment,readRuntimeConfig} from '../secret-config.js';
import {PostgresTrendDigestStore} from './repository.js';
import {PostgresTrendObservationReader} from './observation-reader.js';
import {PostgresTrendReviewArchive} from './review-archive.js';
import type {TrendReaderOptions} from './reader-options.js';

export async function readTrendReaderConfig(env:Record<string,string|undefined>){
  const values=snapshotEnvironment(env,['CAMERY_TENANT_ID','CAMERY_TRENDS_READER_ENABLED','CAMERY_TRENDS_READER_DATABASE_URL','CAMERY_TRENDS_READER_DATABASE_URL_FILE','CAMERY_TRENDS_READER_JOURNAL_DATABASE_URL','CAMERY_TRENDS_READER_JOURNAL_DATABASE_URL_FILE']);
  const enabled=values['CAMERY_TRENDS_READER_ENABLED']??'0';if(enabled==='0')return null;if(enabled!=='1')throw new Error('Invalid trend reader configuration');
  const config=await readRuntimeConfig({CAMERY_TENANT_ID:values['CAMERY_TENANT_ID'],CAMERY_DATABASE_URL:values['CAMERY_TRENDS_READER_DATABASE_URL'],CAMERY_DATABASE_URL_FILE:values['CAMERY_TRENDS_READER_DATABASE_URL_FILE']});
  const hasJournal=values['CAMERY_TRENDS_READER_JOURNAL_DATABASE_URL']!==undefined||values['CAMERY_TRENDS_READER_JOURNAL_DATABASE_URL_FILE']!==undefined;
  const journal=hasJournal?await readRuntimeConfig({CAMERY_TENANT_ID:values['CAMERY_TENANT_ID'],CAMERY_DATABASE_URL:values['CAMERY_TRENDS_READER_JOURNAL_DATABASE_URL'],CAMERY_DATABASE_URL_FILE:values['CAMERY_TRENDS_READER_JOURNAL_DATABASE_URL_FILE']}):null;
  return Object.freeze({tenantId:config.tenantId,databaseUrl:config.databaseUrl,...(journal?{journalDatabaseUrl:journal.databaseUrl}:{})});
}
/** Reuse stored publications and original observations; no migration, scheduler, source fetch, inbox mutation or model. */
export function createTrendReaderRuntime(config:{tenantId:string;databaseUrl:string;journalDatabaseUrl?:string}):{options:TrendReaderOptions;close():Promise<void>}{
  const pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  const journalPool=config.journalDatabaseUrl?new Pool({connectionString:config.journalDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000}):undefined;
  pool.on('error',()=>console.error('Trend reader database unavailable'));journalPool?.on('error',()=>console.error('Trend run journal unavailable'));let closing:Promise<void>|undefined;
  const close=async()=>{const results=await Promise.allSettled([pool.end(),...(journalPool?[journalPool.end()]:[])]);if(results.some(result=>result.status==='rejected'))throw new Error('Trend reader database shutdown failed');};
  const digests=new PostgresTrendDigestStore(pool);
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,digests,health:Object.freeze({listConfigurations:digests.listConfigurations.bind(digests),readCollectorHealth:digests.readCollectorHealth.bind(digests)}),observations:new PostgresTrendObservationReader(pool),archive:new PostgresTrendReviewArchive(pool),...(journalPool?{journal:new PostgresDurableStore(journalPool)}:{})}),close:()=>closing??=close()});
}
