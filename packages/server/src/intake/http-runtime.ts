import {Pool} from 'pg';
import {z} from 'zod';
import {parseIdentity} from '@camery/access';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {readTrendIntakeLocalConfig,type TrendIntakeLocalDeployment} from './local-config.js';
import {CollectorContextSchema,IntakeError,type CollectorContext} from './contracts.js';
import {TrendIntakeApplication} from './application.js';
import {PostgresIntakeRepository} from './repository.js';
import type {TrendIntakeHttpOptions} from './http.js';
import {intakeSnapshot} from './data.js';

export interface TrendIntakeHttpDeployment extends TrendIntakeLocalDeployment{readonly subjectId:string}
const prefix='CAMERY_INTAKE_HTTP_';
/** Uses an existing authenticated subject; no session or collector-token provisioning happens here. */
export async function readTrendIntakeHttpConfig(env:Record<string,string|undefined>):Promise<Readonly<TrendIntakeHttpDeployment>|null>{
  try{
    const values=snapshotEnvironment(env,['CAMERY_TENANT_ID',...['ENABLED','SUBJECT_ID','COLLECTOR_FILE','DATABASE_URL_FILE','DATABASE_URL'].map(name=>prefix+name)]);
    const enabled=z.enum(['0','1']).default('0').parse(values[prefix+'ENABLED']);
    if(enabled==='0'&&values[prefix+'SUBJECT_ID']!==undefined)throw new Error();
    const subjectId=enabled==='1'?IntakeIdSchema.parse(values[prefix+'SUBJECT_ID']):undefined;
    const deployment=await readTrendIntakeLocalConfig(values,'HTTP');
    if(!deployment)return null;
    return Object.freeze({...deployment,subjectId:subjectId!});
  }catch{throw new Error('Invalid trend intake HTTP deployment configuration');}
}

const Invocation=z.strictObject({transport:z.literal('http'),principal:z.unknown()});
/** Mount options for the original HTTP module, with one explicitly bound existing subject and collector. */
export function createTrendIntakeHttpRuntime(config:TrendIntakeHttpDeployment):{options:TrendIntakeHttpOptions;close():Promise<void>}{
  let tenantId:string,subjectId:string,databaseUrl:string,collector:CollectorContext;
  try{
    tenantId=IntakeIdSchema.parse(config.tenantId);subjectId=IntakeIdSchema.parse(config.subjectId);
    collector=CollectorContextSchema.parse(intakeSnapshot(config.collector));if(collector.tenantId!==tenantId)throw new Error();
    databaseUrl=loadServerConfig({CAMERY_TENANT_ID:tenantId,CAMERY_DATABASE_URL:config.databaseUrl}).databaseUrl;
    Object.freeze(collector.allowedPlatforms);Object.freeze(collector);
  }catch{throw new Error('Invalid trend intake HTTP runtime configuration');}
  const pool=new Pool({connectionString:databaseUrl,options:'-c search_path=pg_catalog',max:3,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  pool.on('error',()=>console.error('Trend intake HTTP database connection unavailable'));
  const application=new TrendIntakeApplication(new PostgresIntakeRepository(pool));
  const inFlight=new Set<ReturnType<TrendIntakeApplication['submit']>>();let stopped=false,closing:Promise<void>|undefined;
  const options:TrendIntakeHttpOptions=Object.freeze({tenantId,resolveContext:(invocation:unknown)=>{
    if(stopped)throw new IntakeError('STORAGE_FAILED','HTTP host stopping');
    const request=Invocation.safeParse(invocation);if(!request.success)throw new IntakeError('INVALID_INPUT','HTTP invocation');
    const principal=parseIdentity(request.data.principal);
    if(principal.tenantId!==tenantId||principal.userId!==subjectId)throw new IntakeError('COLLECTOR_MISMATCH','HTTP configured subject');
    return collector;
  },application:Object.freeze({submit:(context:CollectorContext,input:unknown)=>{
    // A call still resolving context must not enter storage after shutdown has begun.
    if(stopped)throw new IntakeError('STORAGE_FAILED','HTTP host stopping');
    const attempt=application.submit(context,input);inFlight.add(attempt);
    void attempt.then(()=>inFlight.delete(attempt),()=>inFlight.delete(attempt));return attempt;
  }})});
  const close=()=>{
    stopped=true;
    return closing??=(async()=>{
      // Preserve the real original outcome; pool shutdown cannot be used as cancellation or proof of no commit.
      await Promise.allSettled(inFlight);
      try{await pool.end();}catch{throw new Error('Trend intake HTTP database shutdown failed');}
    })();
  };
  return Object.freeze({options,close});
}
