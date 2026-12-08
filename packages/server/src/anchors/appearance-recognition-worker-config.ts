import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {z} from 'zod';
import {Name} from '@camery/agents';
import {parseStrictJson} from '@camery/ir/node';
import {AppearanceRecognitionTaskReferenceSchema} from '@camery/ir/appearance-recognition-run';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {BibleTextConfigSchema,readBibleTextProfile} from '../bible-config.js';
import {explicitPostgresAuthority} from '../postgres-authority.js';
import {readProjectDatabaseSecret} from '../projects/config.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

export const RECOGNITION_WORKER_CONFIG_BYTES=1_048_576;
// oxlint-disable-next-line eslint/no-control-regex -- Host paths are explicit regular files, never executable imports.
export const RecognitionWorkerFilePathSchema=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/).refine(isAbsolute);
const OriginalList=z.array(AppearanceRecognitionTaskReferenceSchema).max(128).refine(rows=>new Set(rows.map(row=>JSON.stringify([row.tenantId,row.projectKey,row.runId]))).size===rows.length);
const ModelFiles=z.strictObject({profileFile:RecognitionWorkerFilePathSchema,tokenFile:RecognitionWorkerFilePathSchema});
const Scope={tenantId:AppearanceRecognitionTaskReferenceSchema.shape.tenantId,workerId:Name,originals:OriginalList};
function sameTenant(config:{tenantId:string;originals:readonly {tenantId:string}[]},ctx:z.RefinementCtx){if(config.originals.some(row=>row.tenantId!==config.tenantId))ctx.addIssue({code:'custom',message:'Recognition originals must share configured tenant'});}
export const AppearanceRecognitionWorkerFileSchema=z.strictObject({schema:z.literal('camery.appearance-recognition-worker/v1'),...Scope,textModels:z.array(ModelFiles).max(32)}).superRefine(sameTenant);
export const AppearanceRecognitionWorkerRuntimeSchema=z.strictObject({schema:z.literal('camery.appearance-recognition-worker-runtime/v1'),...Scope,databaseUrl:z.string().min(1).max(8192),models:z.array(BibleTextConfigSchema).max(32)}).superRefine(sameTenant);
export type AppearanceRecognitionWorkerConfig=z.infer<typeof AppearanceRecognitionWorkerRuntimeSchema>;
const keys=['CAMERY_TENANT_ID','CAMERY_APPEARANCE_RECOGNITION_WORKER_ENABLED','CAMERY_APPEARANCE_RECOGNITION_WORKER_CONFIG_FILE','CAMERY_APPEARANCE_RECOGNITION_WORKER_DATABASE_URL_FILE','CAMERY_APPEARANCE_RECOGNITION_WORKER_CONFIG','CAMERY_APPEARANCE_RECOGNITION_WORKER_DATABASE_URL'] as const;
export function captureAppearanceRecognitionWorkerEnvironment(environment:Record<string,string|undefined>){return snapshotEnvironment(environment,keys);}

/** Invoked only by the explicit command. No config or reference file is read at import/construction. */
export async function readRecognitionWorkerJson(pathInput:string,maximumBytes:number):Promise<unknown>{
  if(!Number.isSafeInteger(maximumBytes)||maximumBytes<1||maximumBytes>RECOGNITION_WORKER_CONFIG_BYTES)throw new ProjectApplicationError('INVALID_INPUT','recognition worker input byte limit');
  const path=captureProjectCommand(RecognitionWorkerFilePathSchema,pathInput,'recognition worker filename',8192);
  try{
    const handle=await open(path,'r');try{
      const stat=await handle.stat();if(!stat.isFile()||stat.size===0||stat.size>maximumBytes)throw new Error();
      const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:maximumBytes,autoClose:false}))chunks.push(chunk as Buffer);
      const bytes=Buffer.concat(chunks);if(bytes.length===0||bytes.length>maximumBytes)throw new Error();return parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    }finally{await handle.close();}
  }catch{throw new ProjectApplicationError('INVALID_INPUT','recognition worker complete input file');}
}
/** Default off; explicit manifest, DB secret and each physical model/credential file. No provider request. */
export async function readAppearanceRecognitionWorkerConfig(environment:Record<string,string|undefined>):Promise<AppearanceRecognitionWorkerConfig|null>{
  try{
    const values=captureAppearanceRecognitionWorkerEnvironment(environment),enabled=values['CAMERY_APPEARANCE_RECOGNITION_WORKER_ENABLED']??'0';
    if(values['CAMERY_APPEARANCE_RECOGNITION_WORKER_CONFIG']!==undefined||values['CAMERY_APPEARANCE_RECOGNITION_WORKER_DATABASE_URL']!==undefined)throw new Error();
    if(enabled==='0'){if(keys.some(key=>key!=='CAMERY_TENANT_ID'&&key!=='CAMERY_APPEARANCE_RECOGNITION_WORKER_ENABLED'&&values[key]!==undefined))throw new Error();return null;}if(enabled!=='1')throw new Error();
    const tenantId=AppearanceRecognitionTaskReferenceSchema.shape.tenantId.parse(values['CAMERY_TENANT_ID']),file=RecognitionWorkerFilePathSchema.parse(values['CAMERY_APPEARANCE_RECOGNITION_WORKER_CONFIG_FILE']),databaseFile=RecognitionWorkerFilePathSchema.parse(values['CAMERY_APPEARANCE_RECOGNITION_WORKER_DATABASE_URL_FILE']);
    const config=captureProjectCommand(AppearanceRecognitionWorkerFileSchema,await readRecognitionWorkerJson(file,RECOGNITION_WORKER_CONFIG_BYTES),'recognition worker manifest',RECOGNITION_WORKER_CONFIG_BYTES);if(config.tenantId!==tenantId)throw new Error();
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(databaseFile)}).databaseUrl;explicitPostgresAuthority(databaseUrl);
    const models=[];for(const files of config.textModels){const profile=await readBibleTextProfile(files.profileFile),token=await readProjectDatabaseSecret(files.tokenFile);models.push(BibleTextConfigSchema.parse({...profile,token}));}
    return captureProjectCommand(AppearanceRecognitionWorkerRuntimeSchema,{schema:'camery.appearance-recognition-worker-runtime/v1',tenantId,workerId:config.workerId,originals:config.originals,databaseUrl,models},'recognition worker resolved configuration',RECOGNITION_WORKER_CONFIG_BYTES+16_384);
  }catch{throw new ProjectApplicationError('INVALID_INPUT','appearance recognition worker configuration');}
}
