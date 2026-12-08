import {open} from 'node:fs/promises';
import {Pool} from 'pg';
import {createDefaultQualityPolicy} from '@camery/script/quality';
import {validateQualityPolicy,QUALITY_POLICY_BYTES,type QualityPolicy} from '@camery/script/quality/policy';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {PostgresScreenplayStore,PostgresScreenplayGenerationStore} from '@camery/script/screenplay/node';
import {PostgresQualityStore} from '@camery/script/quality/node';
import {readQualityConfig,type QualityDeploymentConfig} from './quality-config.js';
import {createQualityModelRuntime} from './quality-runtime.js';
import {snapshotEnvironment} from './secret-config.js';
import type {QualityLaunchOptions,QualityLaunchPreset} from './quality-launch-options.js';

async function readPolicy(path:string):Promise<QualityPolicy>{
  if(!path||path.length>4096||!path.isWellFormed()||Array.from(path).some(character=>character.charCodeAt(0)<32||character.charCodeAt(0)===127))throw new Error('Invalid quality policy file');
  const handle=await open(path,'r');
  try{
    if(!(await handle.stat()).isFile())throw new Error('Expected quality policy file');
    const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:QUALITY_POLICY_BYTES,autoClose:false}))chunks.push(chunk as Buffer);
    const bytes=Buffer.concat(chunks);if(bytes.length>QUALITY_POLICY_BYTES)throw new Error('Quality policy file limit');
    return validateQualityPolicy(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  }finally{await handle.close();}
}
export async function readQualityLaunchConfig(env:Record<string,string|undefined>){
  try{
    const values=snapshotEnvironment(env,['CAMERY_QUALITY_LAUNCH_ENABLED','CAMERY_QUALITY_START_ENABLED','CAMERY_QUALITY_REVISION_ENABLED','CAMERY_QUALITY_RELAY_ENABLED','CAMERY_QUALITY_POLICY_FILE']),enabled=values['CAMERY_QUALITY_LAUNCH_ENABLED']??'0',starts=values['CAMERY_QUALITY_START_ENABLED']??'0',revisions=values['CAMERY_QUALITY_REVISION_ENABLED']??'0',relay=values['CAMERY_QUALITY_RELAY_ENABLED']??'0';
    if(!['0','1'].includes(enabled)||!['0','1'].includes(starts)||!['0','1'].includes(revisions)||!['0','1'].includes(relay))throw new Error('Invalid quality launch flags');
    if(enabled==='0')return null;
    const config=await readQualityConfig(env);if(!config)throw new Error('Quality launch requires scoped quality deployment');
    const file=values['CAMERY_QUALITY_POLICY_FILE'],policy=file===undefined?createDefaultQualityPolicy():await readPolicy(file);
    return Object.freeze({...config,policy,startsEnabled:starts==='1',revisionsEnabled:revisions==='1',relayEnabled:relay==='1'});
  }catch{throw new Error('Invalid quality launch configuration');}
}

/** API construction neither creates runs nor schedules batches. Only the explicit start route writes. */
export function createQualityLaunchRuntime(config:QualityDeploymentConfig&{startsEnabled:boolean;revisionsEnabled?:boolean;relayEnabled?:boolean;policy?:QualityPolicy}):{options:QualityLaunchOptions;close():Promise<void>}{
  // The independent 256 KiB policy must not consume the smaller model deployment envelope.
  const {policy:inputPolicy,startsEnabled,revisionsEnabled,relayEnabled,...deployment}=config,policy=validateQualityPolicy(inputPolicy??createDefaultQualityPolicy()),model=createQualityModelRuntime(deployment),executions=model.executions;
  const preset:QualityLaunchPreset|null=executions.story&&executions.continuity&&executions.production&&new Set([executions.story.currency,executions.continuity.currency,executions.production.currency]).size===1
    ?Object.freeze({policy,executions:{story:executions.story,continuity:executions.continuity,production:executions.production},labels:{story:config.texts.story!.label,continuity:config.texts.continuity!.label,production:config.texts.production!.label}}):null;
  const pool=new Pool({connectionString:config.qualityDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});pool.on('error',()=>console.error('Quality launch source unavailable'));let closing:Promise<void>|undefined;
  const outline=new PostgresOutlineStore(pool),scripts=new PostgresScreenplayStore(pool,outline),generations=new PostgresScreenplayGenerationStore(pool,outline),store=new PostgresQualityStore(pool,{outline,scripts,generations});
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,projectId:config.projectId,authorId:config.authorId,startsEnabled,revisionsEnabled:revisionsEnabled===true,relayEnabled:relayEnabled===true,store,outline,scripts,presetFor:(projectId:string)=>projectId===config.projectId?preset:null}),close:()=>closing??=pool.end()});
}
