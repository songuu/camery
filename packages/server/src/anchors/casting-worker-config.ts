import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {z} from 'zod';
import {parseStrictJson} from '@camery/ir/node';
import {AnchorCastingPreparationSchema} from '@camery/ir/anchor-casting';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {readProjectDatabaseSecret} from '../projects/config.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {AnchorCastingDeploymentSchema} from './casting-catalog.js';
import {AnchorCastingConnectionsSchema} from './casting-connections.js';
import {CastingReferenceFilesSchema} from './casting-reference-files.js';
import {CastingImageProbeConfigSchema} from './casting-image-probe.js';
import {CastingWorkflowLimitsSchema} from './casting-workflow.js';

export const CASTING_WORKER_CONFIG_BYTES=20_971_520;
const Id=AnchorCastingPreparationSchema.shape.tenantId;
// oxlint-disable-next-line eslint/no-control-regex -- Configured paths are plain host data, not public command fields.
export const CastingWorkerFilePathSchema=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/).refine(isAbsolute);
export const AnchorCastingWorkerFileSchema=z.strictObject({schema:z.literal('camery.anchor-casting-worker/v1'),tenantId:Id,workerId:Id,deployment:AnchorCastingDeploymentSchema,connections:AnchorCastingConnectionsSchema,referenceFiles:CastingReferenceFilesSchema,imageProbe:CastingImageProbeConfigSchema,limits:CastingWorkflowLimitsSchema,permitPollMs:z.int().min(50).max(60_000)}).superRefine((config,ctx)=>{
  if([config.deployment.tenantId,config.connections.tenantId,config.referenceFiles.tenantId].some(value=>value!==config.tenantId))ctx.addIssue({code:'custom',message:'Worker modules must share the configured business tenant'});
  const connections=new Map(config.connections.connections.map(value=>[value.connectionId,value])),roots=new Map(config.referenceFiles.projects.map(value=>[value.projectKey,value]));
  for(const installed of config.deployment.profiles){
    const connection=connections.get(installed.profile.connectionId),references=Object.keys(installed.profile.referenceParameters).length>0;
    if(!connection||!connection.connectorProfiles.includes(installed.profile.connectorProfile)||installed.projectKeys.some(project=>!connection.projectKeys.includes(project))||references&&(connection.http.maxUploadBytes===undefined||installed.projectKeys.some(project=>!roots.has(project))))ctx.addIssue({code:'custom',message:'Every installed project/profile needs its explicit connection and reference capabilities'});
  }
});
export const AnchorCastingWorkerRuntimeSchema=AnchorCastingWorkerFileSchema.safeExtend({databaseUrl:z.string().min(1).max(8192)});
export type AnchorCastingWorkerConfig=z.infer<typeof AnchorCastingWorkerRuntimeSchema>;
const keys=['CAMERY_TENANT_ID','CAMERY_ANCHOR_CASTING_WORKER_ENABLED','CAMERY_ANCHOR_CASTING_WORKER_CONFIG_FILE','CAMERY_ANCHOR_CASTING_WORKER_DATABASE_URL_FILE','CAMERY_ANCHOR_CASTING_WORKER_CONFIG','CAMERY_ANCHOR_CASTING_WORKER_DATABASE_URL'] as const;
export function captureAnchorCastingWorkerEnvironment(environment:Record<string,string|undefined>){return snapshotEnvironment(environment,keys);}

/** Used only by explicit entry invocation. A config/reference is a bounded regular UTF-8 JSON file, never an executable module. */
export async function readCastingWorkerJson(fileInput:string,maximumBytes:number):Promise<unknown>{
  if(!Number.isSafeInteger(maximumBytes)||maximumBytes<1||maximumBytes>CASTING_WORKER_CONFIG_BYTES+16_384)throw new ProjectApplicationError('INVALID_INPUT','casting worker input byte limit');
  const file=captureProjectCommand(CastingWorkerFilePathSchema,fileInput,'casting worker input filename',8192);
  try{
    const handle=await open(file,'r');
    try{
      const stat=await handle.stat();if(!stat.isFile()||stat.size===0||stat.size>maximumBytes)throw new Error();
      const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:maximumBytes,autoClose:false}))chunks.push(chunk as Buffer);
      const bytes=Buffer.concat(chunks);if(bytes.length===0||bytes.length>maximumBytes)throw new Error();
      return parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    }finally{await handle.close();}
  }catch{throw new ProjectApplicationError('INVALID_INPUT','casting worker complete input file');}
}

/** Capture all environment values before awaits. Disabled workers do not read files or credentials. */
export async function readAnchorCastingWorkerConfig(environment:Record<string,string|undefined>):Promise<AnchorCastingWorkerConfig|null>{
  try{
    const values=captureAnchorCastingWorkerEnvironment(environment),enabled=values['CAMERY_ANCHOR_CASTING_WORKER_ENABLED']??'0';
    if(values['CAMERY_ANCHOR_CASTING_WORKER_CONFIG']!==undefined||values['CAMERY_ANCHOR_CASTING_WORKER_DATABASE_URL']!==undefined)throw new Error();
    if(enabled==='0'){if(keys.some(key=>key!=='CAMERY_TENANT_ID'&&key!=='CAMERY_ANCHOR_CASTING_WORKER_ENABLED'&&values[key]!==undefined))throw new Error();return null;}
    if(enabled!=='1')throw new Error();
    const tenantId=Id.parse(values['CAMERY_TENANT_ID']),configFile=CastingWorkerFilePathSchema.parse(values['CAMERY_ANCHOR_CASTING_WORKER_CONFIG_FILE']),databaseFile=CastingWorkerFilePathSchema.parse(values['CAMERY_ANCHOR_CASTING_WORKER_DATABASE_URL_FILE']);
    const config=captureProjectCommand(AnchorCastingWorkerFileSchema,await readCastingWorkerJson(configFile,CASTING_WORKER_CONFIG_BYTES),'casting worker installation',CASTING_WORKER_CONFIG_BYTES);
    if(config.tenantId!==tenantId)throw new Error();
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(databaseFile)}).databaseUrl;
    return captureProjectCommand(AnchorCastingWorkerRuntimeSchema,{...config,databaseUrl},'casting worker runtime configuration',CASTING_WORKER_CONFIG_BYTES+16_384);
  }catch{throw new ProjectApplicationError('INVALID_INPUT','casting worker configuration');}
}
