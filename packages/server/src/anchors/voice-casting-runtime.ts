import {Pool} from 'pg';
import {z} from 'zod';
import {VoiceCastingCatalogSchema} from '@camery/ir/voice-casting-catalog';
import {loadServerConfig} from '../config.js';
import {explicitPostgresAuthority} from '../postgres-authority.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingDeploymentSchema,createVoiceCastingCatalog,VOICE_CASTING_DEPLOYMENT_BYTES} from './voice-casting-catalog.js';
import type {VoiceCastingRuntimeConfig} from './voice-casting-config.js';
import type {VoiceCastingApplicationOptions} from './voice-casting-application.js';
import {PostgresVoiceCastingStore} from './voice-casting-store.js';
import {PostgresVoiceCastingLaunchStore} from './voice-casting-launch-store.js';
import {PostgresVoiceCastingProgressStore} from './voice-casting-progress.js';
import {PostgresVoiceCastingMediaReader} from './voice-casting-media.js';
import {VoiceCastingReferenceFilesSchema} from './voice-casting-reference-files.js';
import {PostgresVoiceCastingNativeSelection} from './voice-casting-native-selection.js';

const Configuration=z.strictObject({tenantId:VoiceCastingCatalogSchema.shape.tenantId,databaseUrl:z.string().max(8192),preparationsEnabled:z.boolean(),launchesEnabled:z.boolean(),selectionsEnabled:z.boolean().optional(),assetRoots:VoiceCastingReferenceFilesSchema.optional(),deployment:VoiceCastingDeploymentSchema}).refine(value=>value.selectionsEnabled!==true||value.assetRoots!==undefined);
/** Owned API pool/ports only. Construction performs no queries, DDL, worker/model setup, media reads or health requests. */
export function createVoiceCastingRuntime(input:VoiceCastingRuntimeConfig,projects:ProjectApplicationOptions):{readonly options:VoiceCastingApplicationOptions;readonly projectOptions:ProjectApplicationOptions;close():Promise<void>}{
  const config=captureProjectCommand(Configuration,input,'voice API runtime configuration',VOICE_CASTING_DEPLOYMENT_BYTES+1_048_576+16_384);
  if(config.tenantId!==projects.tenantId||config.tenantId!==config.deployment.tenantId||config.assetRoots&&config.assetRoots.tenantId!==config.tenantId)throw new Error('Voice casting Project tenant mismatch');
  const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:config.tenantId,CAMERY_DATABASE_URL:config.databaseUrl}).databaseUrl;explicitPostgresAuthority(databaseUrl);
  const catalog=createVoiceCastingCatalog(config.deployment),pool=new Pool({connectionString:databaseUrl,max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});
  pool.on('error',()=>console.error('Voice casting API storage unavailable'));
  const preparations=new PostgresVoiceCastingStore(pool,config.tenantId),launches=new PostgresVoiceCastingLaunchStore(pool,config.tenantId),pending=new Set<Promise<unknown>>();let stopped=false,closing:Promise<void>|undefined;
  function accept<Result>(execute:()=>Promise<Result>):Promise<Result>{
    if(stopped)return Promise.reject(new ProjectApplicationError('STORAGE_FAILED','voice API host closing'));
    let resolve!:(value:Result|PromiseLike<Result>)=>void,reject!:(reason:unknown)=>void;
    const accepted=new Promise<Result>((complete,failed)=>{resolve=complete;reject=failed;});pending.add(accepted);
    void accepted.then(()=>{pending.delete(accepted);},()=>{pending.delete(accepted);});
    // Register before invoking callbacks, while preserving their synchronous capture-before-first-await behavior.
    try{void Promise.resolve(execute()).then(resolve,reject);}catch(problem){reject(problem);}return accepted;
  }
  const native=config.assetRoots?new PostgresVoiceCastingNativeSelection(pool,config.tenantId,config.assetRoots):undefined;
  const prepare=native?.prepare.bind(native),selection=native&&prepare?Object.freeze({prepare:(input:Parameters<PostgresVoiceCastingNativeSelection['prepare']>[0])=>accept(async()=>{if(config.selectionsEnabled!==true)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice new native selections disabled');return prepare(input);}),assertForAdoption:native.assertForAdoption.bind(native)}):undefined,projectOptions=selection?Object.freeze({...projects,voiceCastingSelection:selection}):projects;
  const options:VoiceCastingApplicationOptions=Object.freeze({tenantId:config.tenantId,preparationsEnabled:config.preparationsEnabled,launchesEnabled:config.launchesEnabled,selectionAvailable:(scope:Parameters<NonNullable<VoiceCastingApplicationOptions['selectionAvailable']>>[0])=>config.selectionsEnabled===true&&scope.tenantId===config.tenantId&&!!config.assetRoots?.projects.some(root=>root.projectKey===scope.projectKey&&root.nativeTenantId===scope.nativeTenantId&&root.nativeProjectId===scope.nativeProjectId),identities:projects.identities,versions:projects.versions,preparations,launches,progress:new PostgresVoiceCastingProgressStore(pool,config.tenantId),media:new PostgresVoiceCastingMediaReader(pool,config.tenantId),profiles:catalog.profiles,modes:catalog.modes,operations:Object.freeze({run:accept})});
  return Object.freeze({options,projectOptions,close:()=>{if(closing)return closing;stopped=true;closing=Promise.allSettled(pending).then(()=>pool.end());return closing;}});
}
