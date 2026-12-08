import {Pool} from 'pg';
import {PostgresVersionStore} from '@camery/versioning/node';
import {PostgresContinuityStore,resolveContinuityNativePredecessor} from '@camery/script/continuity/node';
import type {ProjectApplicationOptions} from './options.js';
import type {EditorialOptions} from '../editorial/options.js';
import type {ContinuityNativeConfig} from './continuity-adoption-config.js';
import type {ContinuityNativeHttpOptions} from './continuity-adoption-http.js';
import {PostgresContinuityProjectIntents} from './continuity-intent-store.js';
import {PostgresContinuityAdoptionSource} from './continuity-adoption-source.js';
import {newProjectObjectId} from './ids.js';

/** Connect only to an explicitly provisioned runtime role. This factory never installs, grants or bypasses existing verifiers. */
export function createContinuityNativeRuntime(config:ContinuityNativeConfig,projects:ProjectApplicationOptions,editorial:EditorialOptions):{options:ContinuityNativeHttpOptions;close():Promise<void>}{
  if(config.tenantId!==projects.tenantId||config.tenantId!==editorial.tenantId||!editorial.continuity||!editorial.screenplayProofs)throw new Error('Continuity native requires matching project and editorial sources');
  const pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});pool.on('error',()=>console.error('Continuity native database unavailable'));let closing:Promise<void>|undefined;
  const continuity=new PostgresContinuityStore(pool,{previousFor:resolveContinuityNativePredecessor}),source=new PostgresContinuityAdoptionSource(pool,config.tenantId,editorial,projects.identities);
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,identities:projects.identities,versions:new PostgresVersionStore(pool),intents:new PostgresContinuityProjectIntents(pool),source,continuity,newId:newProjectObjectId,preparationsEnabled:config.preparationsEnabled===true,decisionsEnabled:config.decisionsEnabled===true}),close:()=>closing??=pool.end()});
}
