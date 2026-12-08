import {Pool} from 'pg';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {PostgresScreenplayStore,PostgresScreenplayGenerationStore} from '@camery/script/screenplay/node';
import {PostgresQualityStore} from '@camery/script/quality/node';
import {PostgresPrecheckStore} from '@camery/compliance/node';
import {snapshotEnvironment,readRuntimeConfig} from '../secret-config.js';
import type {EditorialOptions} from './options.js';
import {PostgresContinuityStore,resolveContinuityNativePredecessor} from '@camery/script/continuity/node';
import {PostgresScreenplayAdoptionSource} from '../projects/screenplay-adoption-source.js';
import {PostgresEditorialRunCatalog} from './run-catalog.js';

export async function readEditorialConfig(env:Record<string,string|undefined>){
  const values=snapshotEnvironment(env,['CAMERY_TENANT_ID','CAMERY_EDITORIAL_ENABLED','CAMERY_EDITORIAL_REASON_WRITING_ENABLED','CAMERY_EDITORIAL_RESOLUTION_WRITING_ENABLED','CAMERY_EDITORIAL_COMPLIANCE_WRITING_ENABLED','CAMERY_EDITORIAL_SCREENPLAY_REVIEW_ENABLED','CAMERY_EDITORIAL_SCREENPLAY_PREPARE_ENABLED','CAMERY_EDITORIAL_SCREENPLAY_GENERATION_DELIVERY_ENABLED','CAMERY_EDITORIAL_SCREENPLAY_LEDGER_PREPARE_ENABLED','CAMERY_EDITORIAL_SCREENPLAY_LEDGER_REVIEW_ENABLED','CAMERY_EDITORIAL_DATABASE_URL','CAMERY_EDITORIAL_DATABASE_URL_FILE']);
  const enabled=values['CAMERY_EDITORIAL_ENABLED']??'0';if(enabled==='0')return null;if(enabled!=='1')throw new Error('Invalid editorial reader configuration');
  const writing=values['CAMERY_EDITORIAL_REASON_WRITING_ENABLED']??'0';if(writing!=='0'&&writing!=='1')throw new Error('Invalid editorial reason-writing configuration');
  const resolving=values['CAMERY_EDITORIAL_RESOLUTION_WRITING_ENABLED']??'0';if(resolving!=='0'&&resolving!=='1')throw new Error('Invalid editorial cycle-resolution configuration');
  const complianceWriting=values['CAMERY_EDITORIAL_COMPLIANCE_WRITING_ENABLED']??'0';if(complianceWriting!=='0'&&complianceWriting!=='1')throw new Error('Invalid editorial compliance-review configuration');
  const screenplayReview=values['CAMERY_EDITORIAL_SCREENPLAY_REVIEW_ENABLED']??'0';if(screenplayReview!=='0'&&screenplayReview!=='1')throw new Error('Invalid editorial screenplay-review configuration');
  const screenplayPrepare=values['CAMERY_EDITORIAL_SCREENPLAY_PREPARE_ENABLED']??'0';if(screenplayPrepare!=='0'&&screenplayPrepare!=='1')throw new Error('Invalid editorial screenplay-preparation configuration');
  const generationDelivery=values['CAMERY_EDITORIAL_SCREENPLAY_GENERATION_DELIVERY_ENABLED']??'0';if(generationDelivery!=='0'&&generationDelivery!=='1')throw new Error('Invalid editorial screenplay generation-delivery configuration');
  const screenplayLedger=values['CAMERY_EDITORIAL_SCREENPLAY_LEDGER_PREPARE_ENABLED']??'0';if(screenplayLedger!=='0'&&screenplayLedger!=='1')throw new Error('Invalid editorial screenplay-ledger preparation configuration');
  const ledgerReview=values['CAMERY_EDITORIAL_SCREENPLAY_LEDGER_REVIEW_ENABLED']??'0';if(ledgerReview!=='0'&&ledgerReview!=='1')throw new Error('Invalid editorial screenplay-ledger review configuration');
  const parsed=await readRuntimeConfig({CAMERY_TENANT_ID:values['CAMERY_TENANT_ID'],CAMERY_DATABASE_URL:values['CAMERY_EDITORIAL_DATABASE_URL'],CAMERY_DATABASE_URL_FILE:values['CAMERY_EDITORIAL_DATABASE_URL_FILE']});
  return Object.freeze({tenantId:parsed.tenantId,databaseUrl:parsed.databaseUrl,reasonWritingEnabled:writing==='1',resolutionWritingEnabled:resolving==='1',complianceWritingEnabled:complianceWriting==='1',screenplayReviewEnabled:screenplayReview==='1',screenplayPrepareEnabled:screenplayPrepare==='1',screenplayGenerationDeliveryEnabled:generationDelivery==='1',screenplayLedgerPrepareEnabled:screenplayLedger==='1',screenplayLedgerReviewEnabled:ledgerReview==='1'});
}
/** Reuse the existing stored-source replay in one database. No installation, grant, run, model or issue mutation. */
export function createEditorialRuntime(config:{tenantId:string;databaseUrl:string;reasonWritingEnabled?:boolean;resolutionWritingEnabled?:boolean;complianceWritingEnabled?:boolean;screenplayReviewEnabled?:boolean;screenplayPrepareEnabled?:boolean;screenplayGenerationDeliveryEnabled?:boolean;screenplayLedgerPrepareEnabled?:boolean;screenplayLedgerReviewEnabled?:boolean}):{options:EditorialOptions;close():Promise<void>}{
  const pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  pool.on('error',()=>console.error('Editorial reader database unavailable'));let closing:Promise<void>|undefined;
  const outline=new PostgresOutlineStore(pool),scripts=new PostgresScreenplayStore(pool,outline),generations=new PostgresScreenplayGenerationStore(pool,outline),quality=new PostgresQualityStore(pool,{outline,scripts,generations});
  const compliance=new PostgresPrecheckStore(pool,{outline,scripts},host=>({actor:host.actor,scope:host.scope,at:host.at,authorize:(request:{action:string;scope:{tenantId:string;projectId:string}})=>['outline:read','screenplay:read'].includes(request.action)&&host.authorize({action:'compliance:read',scope:request.scope})}));
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,runCatalog:new PostgresEditorialRunCatalog(pool),screenplay:scripts,screenplayGenerations:generations,screenplayGenerationDeliveryEnabled:config.screenplayGenerationDeliveryEnabled===true,screenplayReviewEnabled:config.screenplayReviewEnabled===true,screenplayPrepareEnabled:config.screenplayPrepareEnabled===true,screenplayProofs:new PostgresScreenplayAdoptionSource({pool,scripts,outline}),continuity:new PostgresContinuityStore(pool,{previousFor:resolveContinuityNativePredecessor}),screenplayLedgerPrepareEnabled:config.screenplayLedgerPrepareEnabled===true,screenplayLedgerReviewEnabled:config.screenplayLedgerReviewEnabled===true,quality,compliance,reasonWritingEnabled:config.reasonWritingEnabled===true,resolutionWritingEnabled:config.resolutionWritingEnabled===true,complianceWritingEnabled:config.complianceWritingEnabled===true}),close:()=>closing??=pool.end()});
}
