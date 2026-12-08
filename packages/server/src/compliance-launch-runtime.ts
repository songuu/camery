import {open} from 'node:fs/promises';
import {Pool} from 'pg';
import {validatePolicy,POLICY_BYTES} from '@camery/compliance';
import type {Policy} from '@camery/compliance';
import {PostgresPrecheckStore} from '@camery/compliance/node';
import {PostgresOutlineStore} from '@camery/script/outline/node';
import {PostgresScreenplayStore} from '@camery/script/screenplay/node';
import {snapshotEnvironment} from './secret-config.js';
import {readComplianceConfig,type ComplianceDeploymentConfig} from './compliance-config.js';
import {createComplianceModelRuntime} from './compliance-runtime.js';
import {createComplianceWorkerSourceHost} from './compliance-host.js';
import type {ComplianceLaunchOptions,ComplianceLaunchPreset} from './compliance-launch-options.js';

async function readPolicy(path:string):Promise<Policy>{
  if(!path||path.length>4096||!path.isWellFormed()||Array.from(path).some(character=>character.charCodeAt(0)<32||character.charCodeAt(0)===127))throw new Error('Invalid compliance policy file');
  const handle=await open(path,'r');try{if(!(await handle.stat()).isFile())throw new Error();const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:POLICY_BYTES,autoClose:false}))chunks.push(chunk as Buffer);const bytes=Buffer.concat(chunks);if(bytes.length>POLICY_BYTES)throw new Error();return validatePolicy(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));}finally{await handle.close();}
}
export async function readComplianceLaunchConfig(env:Record<string,string|undefined>){
  try{const values=snapshotEnvironment(env,['CAMERY_COMPLIANCE_LAUNCH_ENABLED','CAMERY_COMPLIANCE_START_ENABLED','CAMERY_COMPLIANCE_POLICY_FILE']),enabled=values['CAMERY_COMPLIANCE_LAUNCH_ENABLED']??'0',starts=values['CAMERY_COMPLIANCE_START_ENABLED']??'0';if(!['0','1'].includes(enabled)||!['0','1'].includes(starts))throw new Error();if(enabled==='0')return null;const config=await readComplianceConfig(env);if(!config)throw new Error();const file=values['CAMERY_COMPLIANCE_POLICY_FILE'],policy=file===undefined?null:await readPolicy(file);return Object.freeze({...config,policy,startsEnabled:starts==='1'});}catch{throw new Error('Invalid compliance launch configuration');}
}
/** No fallback policy or legal activation. Missing current configuration still leaves original ACK reading available. */
export function createComplianceLaunchRuntime(config:ComplianceDeploymentConfig&{startsEnabled:boolean;policy:Policy|null}):{options:ComplianceLaunchOptions;close():Promise<void>}{
  // Policy has its own 256 KiB boundary; it must not enter the smaller deployment/model envelope.
  const {policy,startsEnabled,...deployment}=config,model=createComplianceModelRuntime(deployment),preset:ComplianceLaunchPreset|null=policy&&model.execution?Object.freeze({policy,execution:model.execution,label:config.text!.label}):null;
  const pool=new Pool({connectionString:config.complianceDatabaseUrl,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});pool.on('error',()=>console.error('Compliance launch source unavailable'));let closing:Promise<void>|undefined;
  const outline=new PostgresOutlineStore(pool),scripts=new PostgresScreenplayStore(pool,outline),store=new PostgresPrecheckStore(pool,{outline,scripts},createComplianceWorkerSourceHost);
  return Object.freeze({options:Object.freeze({tenantId:config.tenantId,projectId:config.projectId,authorId:config.authorId,startsEnabled,store,scripts,presetFor:(projectId:string)=>projectId===config.projectId?preset:null}),close:()=>closing??=pool.end()});
}
