import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {z} from 'zod';
import {parseStrictJson} from '@camery/ir/node';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {explicitPostgresAuthority} from '../postgres-authority.js';
import {readProjectDatabaseSecret,type ProjectDeploymentConfig} from '../projects/config.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {VoiceCastingCatalogSchema} from '@camery/ir/voice-casting-catalog';
import {VoiceCastingDeploymentSchema,VOICE_CASTING_DEPLOYMENT_BYTES,type VoiceCastingDeployment} from './voice-casting-catalog.js';
import {VoiceCastingReferenceFilesSchema,type VoiceCastingReferenceFiles} from './voice-casting-reference-files.js';

const keys=['CAMERY_TENANT_ID','CAMERY_VOICE_CASTING_ENABLED','CAMERY_VOICE_CASTING_PREPARATIONS_ENABLED','CAMERY_VOICE_CASTING_LAUNCHES_ENABLED','CAMERY_VOICE_CASTING_SELECTIONS_ENABLED','CAMERY_VOICE_CASTING_ASSET_ROOTS_FILE','CAMERY_VOICE_CASTING_CONFIG_FILE','CAMERY_VOICE_CASTING_DATABASE_URL_FILE','CAMERY_VOICE_CASTING_CONFIG','CAMERY_VOICE_CASTING_DATABASE_URL'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- Deployment paths cannot contain control characters.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/).refine(isAbsolute);
const Setup=z.strictObject({tenantId:VoiceCastingCatalogSchema.shape.tenantId,configFile:Path,databaseFile:Path,rootsFile:Path.optional(),preparations:z.enum(['0','1']),launches:z.enum(['0','1']),selections:z.enum(['0','1'])});
const Project=z.strictObject({tenantId:Setup.shape.tenantId,readerDatabaseUrl:z.string().max(8192),adoptionDatabaseUrl:z.string().max(8192)});
export interface VoiceCastingRuntimeConfig{readonly tenantId:string;readonly databaseUrl:string;readonly preparationsEnabled:boolean;readonly launchesEnabled:boolean;readonly selectionsEnabled?:boolean;readonly assetRoots?:VoiceCastingReferenceFiles;readonly deployment:VoiceCastingDeployment}
async function deploymentFile(path:string,maximum=VOICE_CASTING_DEPLOYMENT_BYTES):Promise<unknown>{
  const handle=await open(path,'r');try{
    const stat=await handle.stat();if(!stat.isFile()||stat.size>maximum)throw new Error();
    const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:maximum,autoClose:false}))chunks.push(chunk as Buffer);
    const bytes=Buffer.concat(chunks);if(bytes.length===0||bytes.length>maximum)throw new Error();return parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }finally{await handle.close();}
}
/** Disabled by default. Capture explicit filenames before awaits; no direct credentials/JSON or implicit fallback. */
export async function readVoiceCastingConfig(env:Record<string,string|undefined>,projects:ProjectDeploymentConfig|null):Promise<VoiceCastingRuntimeConfig|null>{
  try{
    const values=snapshotEnvironment(env,keys),enabled=values['CAMERY_VOICE_CASTING_ENABLED']??'0';
    if(values['CAMERY_VOICE_CASTING_CONFIG']!==undefined||values['CAMERY_VOICE_CASTING_DATABASE_URL']!==undefined)throw new Error();
    if(enabled==='0'){if(keys.some(key=>key!=='CAMERY_TENANT_ID'&&key!=='CAMERY_VOICE_CASTING_ENABLED'&&values[key]!==undefined))throw new Error();return null;}if(enabled!=='1'||!projects)throw new Error();
    const project=captureProjectCommand(Project,projects,'voice native deployment prerequisite',32_768),setup=Setup.parse({tenantId:values['CAMERY_TENANT_ID'],configFile:values['CAMERY_VOICE_CASTING_CONFIG_FILE'],databaseFile:values['CAMERY_VOICE_CASTING_DATABASE_URL_FILE'],...(values['CAMERY_VOICE_CASTING_ASSET_ROOTS_FILE']!==undefined?{rootsFile:values['CAMERY_VOICE_CASTING_ASSET_ROOTS_FILE']}:{}),preparations:values['CAMERY_VOICE_CASTING_PREPARATIONS_ENABLED']??'0',launches:values['CAMERY_VOICE_CASTING_LAUNCHES_ENABLED']??'0',selections:values['CAMERY_VOICE_CASTING_SELECTIONS_ENABLED']??'0'});
    if(project.tenantId!==setup.tenantId)throw new Error();
    const deployment=captureProjectCommand(VoiceCastingDeploymentSchema,await deploymentFile(setup.configFile),'complete voice deployment file',VOICE_CASTING_DEPLOYMENT_BYTES);if(deployment.tenantId!==setup.tenantId)throw new Error();
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:setup.tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(setup.databaseFile)}).databaseUrl;
    const actual=explicitPostgresAuthority(databaseUrl),reader=explicitPostgresAuthority(project.readerDatabaseUrl),adoption=explicitPostgresAuthority(project.adoptionDatabaseUrl);
    if([reader,adoption].some(expected=>actual.host!==expected.host||actual.port!==expected.port||actual.database!==expected.database))throw new Error();
    const assetRoots=setup.rootsFile===undefined?undefined:captureProjectCommand(VoiceCastingReferenceFilesSchema,await deploymentFile(setup.rootsFile,1_048_576),'voice complete API project roots',1_048_576);if(assetRoots&&assetRoots.tenantId!==setup.tenantId||setup.selections==='1'&&!assetRoots)throw new Error();
    return Object.freeze({tenantId:setup.tenantId,databaseUrl,preparationsEnabled:setup.preparations==='1',launchesEnabled:setup.launches==='1',selectionsEnabled:setup.selections==='1',...(assetRoots?{assetRoots}:{}),deployment});
  }catch{throw new Error('Invalid voice casting API configuration');}
}
