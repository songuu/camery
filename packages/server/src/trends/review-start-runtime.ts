import {Pool} from 'pg';
import {z} from 'zod';
import {freeze} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {accessId} from '@camery/access';
import {snapshotEnvironment,readRuntimeConfig} from '../secret-config.js';
import {readBibleTextProfile,type BibleTextProfile} from '../bible-config.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import type {SharedCandidateApplication} from '../projects/shared-candidate-application.js';
import {PostgresTrendReviewTaskRegistry} from './review-task-registry.js';
import {PostgresTrendDigestStore} from './repository.js';
import {NativeTrendApplication} from './native-application.js';
import {CandidateTrendApplication} from './candidate-application.js';
import {createTrendReviewPreset} from './review-start-data.js';
import type {TrendReviewStartOptions} from './review-start-options.js';
import type {TrendReaderOptions} from './reader-options.js';
import {createTrendReviewAnswerPort} from './review-answer-store.js';

const prefix='CAMERY_TRENDS_REVIEW_START_';
const names=['ENABLED','STARTS_ENABLED','ANSWERS_ENABLED','ANSWER_DATABASE_URL_FILE','ANSWER_DATABASE_URL','PROJECT_ID','AUTHOR_ID','DATABASE_URL_FILE','DATABASE_URL','TEXT_CONFIG_FILE','TEXT_TOKEN_FILE','TEXT_TOKEN'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- Deployment paths are data, never executable command text.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
const Deployment=z.strictObject({tenantId:accessId,projectId:accessId,authorId:accessId,databaseFile:Path,textFile:Path.optional(),answerDatabaseFile:Path.optional()});
export interface TrendReviewStartDeployment{
  readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly databaseUrl:string;
  readonly startsEnabled:boolean;readonly text:BibleTextProfile|null;
  readonly answersEnabled?:boolean;readonly answerDatabaseUrl?:string;
}
/** Explicit separate credential for intent storage. Model credentials and any API/admin fallback are absent. */
export async function readTrendReviewStartConfig(env:Record<string,string|undefined>):Promise<Readonly<TrendReviewStartDeployment>|null>{
  try{
    const values=snapshotEnvironment(env,['CAMERY_TENANT_ID',...names.map(name=>prefix+name)]),enabled=values[prefix+'ENABLED']??'0',starts=values[prefix+'STARTS_ENABLED']??'0',answers=values[prefix+'ANSWERS_ENABLED']??'0';
    if(![enabled,starts,answers].every(value=>value==='0'||value==='1')||['DATABASE_URL','ANSWER_DATABASE_URL','TEXT_TOKEN_FILE','TEXT_TOKEN'].some(name=>values[prefix+name]!==undefined))throw new Error();
    if(enabled==='0'){if(names.some(name=>!['ENABLED','STARTS_ENABLED','ANSWERS_ENABLED'].includes(name)&&values[prefix+name]!==undefined)||starts==='1'||answers==='1')throw new Error();return null;}
    const input=Deployment.parse({tenantId:values['CAMERY_TENANT_ID'],projectId:values[prefix+'PROJECT_ID'],authorId:values[prefix+'AUTHOR_ID'],databaseFile:values[prefix+'DATABASE_URL_FILE'],...(values[prefix+'TEXT_CONFIG_FILE']===undefined?{}:{textFile:values[prefix+'TEXT_CONFIG_FILE']}),...(values[prefix+'ANSWER_DATABASE_URL_FILE']===undefined?{}:{answerDatabaseFile:values[prefix+'ANSWER_DATABASE_URL_FILE']})});
    const database=await readRuntimeConfig({CAMERY_TENANT_ID:input.tenantId,CAMERY_DATABASE_URL_FILE:input.databaseFile}),text=input.textFile?await readBibleTextProfile(input.textFile):null;
    const answerDatabase=input.answerDatabaseFile?await readRuntimeConfig({CAMERY_TENANT_ID:input.tenantId,CAMERY_DATABASE_URL_FILE:input.answerDatabaseFile}):null;
    if(starts==='1'&&!text||answers==='1'&&!answerDatabase)throw new Error();
    return freeze({tenantId:input.tenantId,projectId:input.projectId,authorId:input.authorId,databaseUrl:database.databaseUrl,startsEnabled:starts==='1',text,answersEnabled:answers==='1',...(answerDatabase?{answerDatabaseUrl:answerDatabase.databaseUrl}:{})});
  }catch{throw new Error('Invalid trend review start configuration');}
}

type ProjectReads=Pick<ProjectApplicationOptions,'tenantId'|'identities'|'reads'>;
/** Owns intent storage and optional explicit answer connection; borrowed journal/archive ports remain read-only. */
export async function createTrendReviewStartRuntime(supplied:TrendReviewStartDeployment,projects?:ProjectReads,candidates?:Pick<SharedCandidateApplication,'readForTrendReview'>,reader?:Pick<TrendReaderOptions,'tenantId'|'journal'|'archive'>):Promise<{readonly options:TrendReviewStartOptions;close():Promise<void>}>{
  const config=freeze(snapshotJson(supplied,65536));
  if(config.answersEnabled!==undefined&&typeof config.answersEnabled!=='boolean'||config.answerDatabaseUrl!==undefined&&(typeof config.answerDatabaseUrl!=='string'||config.answerDatabaseUrl.length===0)||config.answersEnabled===true&&!config.answerDatabaseUrl)throw new Error('Trend answer configuration unavailable');
  if(projects&&projects.tenantId!==config.tenantId||reader&&reader.tenantId!==config.tenantId||config.startsEnabled&&(!config.text||!projects&&!candidates))throw new Error('Trend review start source configuration unavailable');
  const presets=config.text?(['development','screening'] as const).map(role=>createTrendReviewPreset(config.text!,role)):[];
  const pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:3,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  pool.on('error',()=>console.error('Trend review intent storage unavailable'));let answerPool:Pool|undefined,closing:Promise<void>|undefined;
  const release=async()=>{const results=await Promise.allSettled([pool.end(),...(answerPool?[answerPool.end()]:[])]);if(results.some(result=>result.status==='rejected'))throw new Error('Trend review storage shutdown failed');},close=()=>closing??=release();
  try{
    if(config.answerDatabaseUrl){answerPool=new Pool({connectionString:config.answerDatabaseUrl,options:'-c search_path=pg_catalog',max:2,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});answerPool.on('error',()=>console.error('Trend review answer storage unavailable'));}
    const registry=new PostgresTrendReviewTaskRegistry(pool),trends=new PostgresTrendDigestStore(pool),analysis={differentiateBatch:trends.differentiateBatch.bind(trends)};
    const native=projects?new NativeTrendApplication({tenantId:config.tenantId,identities:projects.identities,reads:projects.reads,trends:analysis}):null;
    const candidate=candidates?new CandidateTrendApplication({tenantId:config.tenantId,candidates:{readForTrendReview:candidates.readForTrendReview.bind(candidates)},trends:analysis}):null;
    const rawOptions:TrendReviewStartOptions={tenantId:config.tenantId,projectId:config.projectId,authorId:config.authorId,startsEnabled:config.startsEnabled,
      registry:Object.freeze({read:registry.read.bind(registry),put:registry.put.bind(registry),catalog:registry.catalog.bind(registry)}),configurations:Object.freeze({readConfiguration:trends.readConfiguration.bind(trends),listConfigurations:trends.listConfigurations.bind(trends)}),
      ...(answerPool?{answers:createTrendReviewAnswerPort(answerPool,config.answersEnabled===true)}:{}),
      ...(reader?.journal?{progress:Object.freeze({journal:Object.freeze({get:reader.journal.get.bind(reader.journal),steps:reader.journal.steps.bind(reader.journal)}),...(reader.archive?{archive:Object.freeze({read:reader.archive.read.bind(reader.archive)})}:{})})}:{}),
      ...(native?{native:Object.freeze({text:native.text.bind(native),list:native.list.bind(native)})}:{}),...(candidate?{candidate:Object.freeze({text:candidate.text.bind(candidate),list:candidate.list.bind(candidate)})}:{}),
      presetFor:(projectId,role)=>projectId===config.projectId?presets.find(preset=>preset.role===role)??null:null};
    const options=Object.freeze(rawOptions);
    return Object.freeze({options,close});
  }catch{await close().catch(()=>{});throw new Error('Trend review start runtime unavailable');}
}
