import {open} from 'node:fs/promises';
import {z} from 'zod';
import {Id} from '@camery/script/contracts';
import {snapshotEnvironment} from './secret-config.js';
import {loadServerConfig} from './config.js';
import {readProjectDatabaseSecret} from './projects/config.js';
import {ADAPTATION_PRODUCTION_BYTES,captureAdaptationProductionIntent} from './adaptation-production-contracts.js';
import type {AdaptationProductionIntent} from './adaptation-production-contracts.js';

const prefix='CAMERY_ADAPTATION_PRODUCER_';
const names=['ENABLED','PROJECT_ID','AUTHOR_ID','DATABASE_URL_FILE','DATABASE_URL','INTENT_FILE','POLL_MS'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- Deployment paths are data and cannot contain control characters.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
const Deployment=z.strictObject({tenantId:Id,projectId:Id,authorId:Id,databaseFile:Path,intentFile:Path.optional(),pollMs:z.coerce.number().int().min(50).max(60000)});
export interface AdaptationProductionDeployment{
  readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly journalDatabaseUrl:string;readonly pollMs:number;
  readonly seed:Readonly<AdaptationProductionIntent>|null;readonly seedUnavailable:boolean;
}
async function readSeed(file:string):Promise<Readonly<AdaptationProductionIntent>>{
  const handle=await open(file,'r');let bytes:Buffer;
  try{
    if(!(await handle.stat()).isFile())throw new Error();const chunks:Buffer[]=[];
    for await(const chunk of handle.createReadStream({start:0,end:ADAPTATION_PRODUCTION_BYTES,autoClose:false}))chunks.push(chunk as Buffer);
    bytes=Buffer.concat(chunks);if(bytes.length>ADAPTATION_PRODUCTION_BYTES)throw new Error();
  }finally{await handle.close();}
  return captureAdaptationProductionIntent(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
/** Default off, dedicated journal credential, and no fallback to API/adoption/task database credentials. */
export async function readAdaptationProductionConfig(env:Record<string,string|undefined>):Promise<Readonly<AdaptationProductionDeployment>|null>{
  try{
    const values=snapshotEnvironment(env,['CAMERY_TENANT_ID',...names.map(name=>prefix+name)]),enabled=values[prefix+'ENABLED']??'0';
    if(values[prefix+'DATABASE_URL']!==undefined||!['0','1'].includes(enabled))throw new Error();
    if(enabled==='0'){if(names.some(name=>name!=='ENABLED'&&values[prefix+name]!==undefined))throw new Error();return null;}
    const input=Deployment.parse({tenantId:values['CAMERY_TENANT_ID'],projectId:values[prefix+'PROJECT_ID'],authorId:values[prefix+'AUTHOR_ID'],databaseFile:values[prefix+'DATABASE_URL_FILE'],...(values[prefix+'INTENT_FILE']===undefined?{}:{intentFile:values[prefix+'INTENT_FILE']}),pollMs:values[prefix+'POLL_MS']??'1000'});
    const journalDatabaseUrl=loadServerConfig({CAMERY_TENANT_ID:input.tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(input.databaseFile)}).databaseUrl;
    let seed:Readonly<AdaptationProductionIntent>|null=null,seedUnavailable=false;
    if(input.intentFile){try{seed=await readSeed(input.intentFile);}catch{seedUnavailable=true;}}
    return Object.freeze({tenantId:input.tenantId,projectId:input.projectId,authorId:input.authorId,journalDatabaseUrl,pollMs:input.pollMs,seed,seedUnavailable});
  }catch{throw new Error('Invalid adaptation production configuration');}
}
