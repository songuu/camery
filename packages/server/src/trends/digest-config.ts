import {open} from 'node:fs/promises';
import {z} from 'zod';
import {freeze} from '@camery/methods';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {snapshotEnvironment,readRuntimeConfig} from '../secret-config.js';
import {TREND_DIGEST_SCHEDULE_BYTES,captureTrendDigestSchedule,type TrendDigestScheduleSeed} from './digest-host.js';

const prefix='CAMERY_TRENDS_SCHEDULER_';
const names=['ENABLED','WORKER_ID','SCHEDULE_FILE','DIGEST_DATABASE_URL_FILE','TASK_DATABASE_URL_FILE','DIGEST_DATABASE_URL','TASK_DATABASE_URL','POLL_MS','DATES_PER_ROUND'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- Deployment paths are data, never shell commands.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
const Deployment=z.strictObject({tenantId:IntakeIdSchema,workerId:IntakeIdSchema,scheduleFile:Path,digestDatabaseFile:Path,taskDatabaseFile:Path,pollMs:z.coerce.number().int().min(50).max(60000),datesPerRound:z.coerce.number().int().min(1).max(100)});
export interface TrendDigestDeployment{
  readonly tenantId:string;readonly workerId:string;readonly schedule:TrendDigestScheduleSeed;
  readonly digestDatabaseUrl:string;readonly taskDatabaseUrl:string;readonly pollMs:number;readonly datesPerRound:number;
}
async function readSchedule(file:string):Promise<Readonly<TrendDigestScheduleSeed>>{
  const handle=await open(file,'r');let bytes:Buffer;
  try{
    if(!(await handle.stat()).isFile())throw new Error();
    const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:TREND_DIGEST_SCHEDULE_BYTES,autoClose:false}))chunks.push(chunk as Buffer);
    bytes=Buffer.concat(chunks);if(bytes.length>TREND_DIGEST_SCHEDULE_BYTES)throw new Error();
  }finally{await handle.close();}
  return captureTrendDigestSchedule(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
/** Explicit default-off deployment; the pinned first date is never inferred from the process clock on restart. */
export async function readTrendDigestConfig(env:Record<string,string|undefined>):Promise<Readonly<TrendDigestDeployment>|null>{
  try{
    const values=snapshotEnvironment(env,['CAMERY_TENANT_ID',...names.map(name=>prefix+name)]),enabled=values[prefix+'ENABLED']??'0';
    if(!['0','1'].includes(enabled)||values[prefix+'DIGEST_DATABASE_URL']!==undefined||values[prefix+'TASK_DATABASE_URL']!==undefined)throw new Error();
    if(enabled==='0'){if(names.some(name=>name!=='ENABLED'&&values[prefix+name]!==undefined))throw new Error();return null;}
    const input=Deployment.parse({tenantId:values['CAMERY_TENANT_ID'],workerId:values[prefix+'WORKER_ID'],scheduleFile:values[prefix+'SCHEDULE_FILE'],digestDatabaseFile:values[prefix+'DIGEST_DATABASE_URL_FILE'],taskDatabaseFile:values[prefix+'TASK_DATABASE_URL_FILE'],pollMs:values[prefix+'POLL_MS']??'1000',datesPerRound:values[prefix+'DATES_PER_ROUND']??'20'});
    const schedule=await readSchedule(input.scheduleFile);
    const digest=await readRuntimeConfig({CAMERY_TENANT_ID:input.tenantId,CAMERY_DATABASE_URL_FILE:input.digestDatabaseFile}),tasks=await readRuntimeConfig({CAMERY_TENANT_ID:input.tenantId,CAMERY_DATABASE_URL_FILE:input.taskDatabaseFile});
    return freeze({tenantId:input.tenantId,workerId:input.workerId,schedule,digestDatabaseUrl:digest.databaseUrl,taskDatabaseUrl:tasks.databaseUrl,pollMs:input.pollMs,datesPerRound:input.datesPerRound});
  }catch{throw new Error('Invalid trend digest scheduler configuration');}
}
