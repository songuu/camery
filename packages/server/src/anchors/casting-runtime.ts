import {Pool} from 'pg';
import {z} from 'zod';
import {AnchorCastingCatalogSchema} from '@camery/ir/anchor-casting';
import {loadServerConfig} from '../config.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {createAnchorCastingCatalog,AnchorCastingDeploymentSchema,ANCHOR_CASTING_DEPLOYMENT_BYTES} from './casting-catalog.js';
import type {AnchorCastingRuntimeConfig} from './casting-config.js';
import type {AnchorCastingApplicationOptions} from './casting-application.js';
import {PostgresAnchorCastingStore} from './casting-store.js';
import {PostgresAnchorCastingLaunchStore} from './casting-launch-store.js';
import {PostgresCastingProgressStore} from './casting-progress.js';
import {PostgresCastingMediaReader} from './casting-media.js';
import {CastingReferenceFilesSchema} from './casting-reference-files.js';
import {PostgresCastingNativeSelection} from './casting-native-selection.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

const Configuration=z.strictObject({tenantId:AnchorCastingCatalogSchema.shape.tenantId,databaseUrl:z.string().max(8192),preparationsEnabled:z.boolean(),launchesEnabled:z.boolean().default(false),selectionsEnabled:z.boolean().default(false),assetRoots:CastingReferenceFilesSchema.optional(),deployment:AnchorCastingDeploymentSchema}).refine(value=>!value.selectionsEnabled||value.assetRoots!==undefined);
/** Builds installed lookup/preparation ports only. No DDL, role probe, Comfy transport, worker or health request. */
export function createAnchorCastingRuntime(input:AnchorCastingRuntimeConfig,projects:ProjectApplicationOptions):{readonly options:AnchorCastingApplicationOptions;readonly projectOptions:ProjectApplicationOptions;close():Promise<void>}{
  const config=captureProjectCommand(Configuration,input,'anchor casting runtime configuration',ANCHOR_CASTING_DEPLOYMENT_BYTES+1_048_576+16_384);
  if(projects.tenantId!==config.tenantId||config.deployment.tenantId!==config.tenantId||config.assetRoots&&config.assetRoots.tenantId!==config.tenantId)throw new Error('Anchor casting project tenant mismatch');
  const roots=config.assetRoots===undefined?undefined:captureProjectCommand(CastingReferenceFilesSchema,config.assetRoots,'casting complete API asset roots',1_048_576);
  const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:config.tenantId,CAMERY_DATABASE_URL:config.databaseUrl}).databaseUrl;
  const catalog=createAnchorCastingCatalog(config.deployment);
  const pool=new Pool({connectionString:databaseUrl,max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});
  pool.on('error',()=>console.error('Anchor casting preparation storage unavailable'));let closing:Promise<void>|undefined;
  const native=roots?new PostgresCastingNativeSelection(pool,config.tenantId,roots):undefined;
  const prepare=native?.prepare.bind(native);
  const selection=native&&prepare?Object.freeze({prepare:(input:Parameters<PostgresCastingNativeSelection['prepare']>[0])=>{if(!config.selectionsEnabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','casting new native selections disabled');return prepare(input);},assertForAdoption:native.assertForAdoption.bind(native)}):undefined;
  const projectOptions=Object.freeze({...projects,...(selection?{castingSelection:selection}:{}),modeCapabilities:catalog.modeCapabilities});
  const options:AnchorCastingApplicationOptions=Object.freeze({tenantId:config.tenantId,preparationsEnabled:config.preparationsEnabled,launchesEnabled:config.launchesEnabled,selectionAvailable:(scope:Parameters<NonNullable<AnchorCastingApplicationOptions['selectionAvailable']>>[0])=>config.selectionsEnabled&&scope.tenantId===config.tenantId&&!!roots?.projects.some(root=>root.projectKey===scope.projectKey&&root.nativeTenantId===scope.nativeTenantId&&root.nativeProjectId===scope.nativeProjectId),launches:new PostgresAnchorCastingLaunchStore(pool),progress:new PostgresCastingProgressStore(pool),media:new PostgresCastingMediaReader(pool,config.tenantId),identities:projects.identities,versions:projects.versions,preparations:new PostgresAnchorCastingStore(pool),profiles:catalog.profiles,modes:catalog.modes});
  return Object.freeze({options,projectOptions,close:()=>closing??=pool.end()});
}
