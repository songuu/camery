import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {z} from 'zod';
import {parseStrictJson} from '@camery/ir/node';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {readProjectDatabaseSecret,type ProjectDeploymentConfig} from '../projects/config.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {AnchorCastingCatalogSchema} from '@camery/ir/anchor-casting';
import {AnchorCastingDeploymentSchema,ANCHOR_CASTING_DEPLOYMENT_BYTES,type AnchorCastingDeployment} from './casting-catalog.js';
import {CastingReferenceFilesSchema,type CastingReferenceFiles} from './casting-reference-files.js';

const keys=['CAMERY_TENANT_ID','CAMERY_ANCHOR_CASTING_ENABLED','CAMERY_ANCHOR_CASTING_PREPARATIONS_ENABLED','CAMERY_ANCHOR_CASTING_LAUNCHES_ENABLED','CAMERY_ANCHOR_CASTING_SELECTIONS_ENABLED','CAMERY_ANCHOR_CASTING_ASSET_ROOTS_FILE','CAMERY_ANCHOR_CASTING_ASSET_ROOTS','CAMERY_ANCHOR_CASTING_CONFIG_FILE','CAMERY_ANCHOR_CASTING_DATABASE_URL_FILE','CAMERY_ANCHOR_CASTING_DATABASE_URL','CAMERY_ANCHOR_CASTING_CONFIG'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- Installation paths are plain data and must be absolute, with no terminal controls.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/).refine(isAbsolute);
const Setup=z.strictObject({tenantId:AnchorCastingCatalogSchema.shape.tenantId,configFile:Path,databaseFile:Path,preparations:z.enum(['0','1']),launches:z.enum(['0','1']),selections:z.enum(['0','1']),assetRootsFile:Path.optional()});
const Project=z.strictObject({tenantId:Setup.shape.tenantId,readerDatabaseUrl:z.string().max(8192),adoptionDatabaseUrl:z.string().max(8192)});
export interface AnchorCastingRuntimeConfig{readonly tenantId:string;readonly databaseUrl:string;readonly preparationsEnabled:boolean;readonly launchesEnabled?:boolean;readonly selectionsEnabled?:boolean;readonly assetRoots?:CastingReferenceFiles;readonly deployment:AnchorCastingDeployment}
async function deploymentFile(file:string,maximumBytes=ANCHOR_CASTING_DEPLOYMENT_BYTES):Promise<unknown>{
  const handle=await open(file,'r');
  try{
    const stat=await handle.stat();if(!stat.isFile()||stat.size>maximumBytes)throw new Error();
    const chunks:Buffer[]=[];
    for await(const chunk of handle.createReadStream({start:0,end:maximumBytes,autoClose:false}))chunks.push(chunk as Buffer);
    const bytes=Buffer.concat(chunks);if(bytes.length===0||bytes.length>maximumBytes)throw new Error();
    return parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }finally{await handle.close();}
}
/** Capture configured filenames before awaits. Disabled deployments do not read files, credentials or model registries. */
export async function readAnchorCastingConfig(env:Record<string,string|undefined>,projects:ProjectDeploymentConfig|null):Promise<AnchorCastingRuntimeConfig|null>{
  try{
    const values=snapshotEnvironment(env,keys),enabled=values['CAMERY_ANCHOR_CASTING_ENABLED']??'0';
    if(values['CAMERY_ANCHOR_CASTING_DATABASE_URL']!==undefined||values['CAMERY_ANCHOR_CASTING_CONFIG']!==undefined||values['CAMERY_ANCHOR_CASTING_ASSET_ROOTS']!==undefined)throw new Error();
    if(enabled==='0'){if(keys.some(key=>key!=='CAMERY_TENANT_ID'&&key!=='CAMERY_ANCHOR_CASTING_ENABLED'&&values[key]!==undefined))throw new Error();return null;}
    if(enabled!=='1'||!projects)throw new Error();
    const project=captureProjectCommand(Project,projects,'anchor casting native deployment prerequisite',32_768);
    const setup=Setup.parse({tenantId:values['CAMERY_TENANT_ID'],configFile:values['CAMERY_ANCHOR_CASTING_CONFIG_FILE'],databaseFile:values['CAMERY_ANCHOR_CASTING_DATABASE_URL_FILE'],preparations:values['CAMERY_ANCHOR_CASTING_PREPARATIONS_ENABLED']??'0',launches:values['CAMERY_ANCHOR_CASTING_LAUNCHES_ENABLED']??'0',selections:values['CAMERY_ANCHOR_CASTING_SELECTIONS_ENABLED']??'0',assetRootsFile:values['CAMERY_ANCHOR_CASTING_ASSET_ROOTS_FILE']});
    if(setup.tenantId!==project.tenantId)throw new Error();
    const deployment=captureProjectCommand(AnchorCastingDeploymentSchema,await deploymentFile(setup.configFile),'anchor casting deployment file',ANCHOR_CASTING_DEPLOYMENT_BYTES);
    if(deployment.tenantId!==setup.tenantId)throw new Error();
    const assetRoots=setup.assetRootsFile===undefined?undefined:captureProjectCommand(CastingReferenceFilesSchema,await deploymentFile(setup.assetRootsFile,1_048_576),'casting API asset roots',1_048_576);
    if(assetRoots&&assetRoots.tenantId!==setup.tenantId||setup.selections==='1'&&!assetRoots)throw new Error();
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:setup.tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(setup.databaseFile)}).databaseUrl;
    const expected=new URL(project.adoptionDatabaseUrl),actual=new URL(databaseUrl);
    if(actual.hostname!==expected.hostname||(actual.port||'5432')!==(expected.port||'5432')||actual.pathname!==expected.pathname)throw new Error();
    return Object.freeze({tenantId:setup.tenantId,databaseUrl,preparationsEnabled:setup.preparations==='1',launchesEnabled:setup.launches==='1',selectionsEnabled:setup.selections==='1',...(assetRoots?{assetRoots}:{}),deployment});
  }catch{throw new Error('Invalid anchor casting configuration');}
}
