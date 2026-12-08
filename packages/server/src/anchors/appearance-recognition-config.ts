import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {z} from 'zod';
import {parseStrictJson} from '@camery/ir/node';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {explicitPostgresAuthority} from '../postgres-authority.js';
import {readProjectDatabaseSecret,type ProjectDeploymentConfig} from '../projects/config.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {AppearanceRecognitionKeySchema,AppearanceRecognitionProfileSchema} from './appearance-recognition-record.js';

export const APPEARANCE_RECOGNITION_DEPLOYMENT_BYTES=1_048_576;
export const AppearanceRecognitionDeploymentSchema=z.strictObject({schema:z.literal('camery.appearance-recognition-api/v1'),tenantId:AppearanceRecognitionKeySchema.shape.tenantId,profiles:z.array(AppearanceRecognitionProfileSchema).max(32).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length)});
export type AppearanceRecognitionDeployment=z.infer<typeof AppearanceRecognitionDeploymentSchema>;
export interface AppearanceRecognitionRuntimeConfig{readonly tenantId:string;readonly databaseUrl:string;readonly startsEnabled:boolean;readonly deployment:AppearanceRecognitionDeployment}
const keys=['CAMERY_TENANT_ID','CAMERY_APPEARANCE_RECOGNITION_ENABLED','CAMERY_APPEARANCE_RECOGNITION_STARTS_ENABLED','CAMERY_APPEARANCE_RECOGNITION_CONFIG_FILE','CAMERY_APPEARANCE_RECOGNITION_DATABASE_URL_FILE','CAMERY_APPEARANCE_RECOGNITION_CONFIG','CAMERY_APPEARANCE_RECOGNITION_DATABASE_URL'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- Deployment files are explicit absolute host paths, never public request fields.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/).refine(isAbsolute);
const Setup=z.strictObject({tenantId:AppearanceRecognitionKeySchema.shape.tenantId,configFile:Path,databaseFile:Path,starts:z.enum(['0','1'])});
const Project=z.strictObject({tenantId:Setup.shape.tenantId,readerDatabaseUrl:z.string().max(8192),adoptionDatabaseUrl:z.string().max(8192)});
async function deploymentFile(path:string):Promise<unknown>{
  const handle=await open(path,'r');try{const stat=await handle.stat();if(!stat.isFile()||stat.size>APPEARANCE_RECOGNITION_DEPLOYMENT_BYTES)throw new Error();const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:APPEARANCE_RECOGNITION_DEPLOYMENT_BYTES,autoClose:false}))chunks.push(chunk as Buffer);const bytes=Buffer.concat(chunks);if(bytes.length===0||bytes.length>APPEARANCE_RECOGNITION_DEPLOYMENT_BYTES)throw new Error();return parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}finally{await handle.close();}
}
/** Read deployment data only when explicitly enabled. No direct URL/JSON, fallback profile or provider request. */
export async function readAppearanceRecognitionConfig(env:Record<string,string|undefined>,projects:ProjectDeploymentConfig|null):Promise<AppearanceRecognitionRuntimeConfig|null>{
  try{
    const values=snapshotEnvironment(env,keys),enabled=values['CAMERY_APPEARANCE_RECOGNITION_ENABLED']??'0';if(values['CAMERY_APPEARANCE_RECOGNITION_CONFIG']!==undefined||values['CAMERY_APPEARANCE_RECOGNITION_DATABASE_URL']!==undefined)throw new Error();
    if(enabled==='0'){if(keys.some(key=>key!=='CAMERY_TENANT_ID'&&key!=='CAMERY_APPEARANCE_RECOGNITION_ENABLED'&&values[key]!==undefined))throw new Error();return null;}if(enabled!=='1'||!projects)throw new Error();
    const project=captureProjectCommand(Project,projects,'appearance recognition native deployment prerequisite',32_768),setup=Setup.parse({tenantId:values['CAMERY_TENANT_ID'],configFile:values['CAMERY_APPEARANCE_RECOGNITION_CONFIG_FILE'],databaseFile:values['CAMERY_APPEARANCE_RECOGNITION_DATABASE_URL_FILE'],starts:values['CAMERY_APPEARANCE_RECOGNITION_STARTS_ENABLED']??'0'});if(project.tenantId!==setup.tenantId)throw new Error();
    const deployment=captureProjectCommand(AppearanceRecognitionDeploymentSchema,await deploymentFile(setup.configFile),'complete appearance recognition deployment',APPEARANCE_RECOGNITION_DEPLOYMENT_BYTES);if(deployment.tenantId!==setup.tenantId)throw new Error();
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:setup.tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(setup.databaseFile)}).databaseUrl,expected=explicitPostgresAuthority(project.adoptionDatabaseUrl),actual=explicitPostgresAuthority(databaseUrl);if(actual.host!==expected.host||actual.port!==expected.port||actual.database!==expected.database)throw new Error();
    return Object.freeze({tenantId:setup.tenantId,databaseUrl,startsEnabled:setup.starts==='1',deployment});
  }catch{throw new Error('Invalid appearance recognition API configuration');}
}
