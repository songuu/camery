import {Pool} from 'pg';
import {z} from 'zod';
import {MethodRegistry} from '@camery/methods';
import {createAppearanceRecognitionMethodPack} from '@camery/script/appearance/node';
import {AppearanceRecognitionTaskReferenceSchema} from '@camery/ir/appearance-recognition-run';
import {AppearanceRecognitionInstalledCatalogSchema,APPEARANCE_RECOGNITION_CATALOG_BYTES} from '@camery/ir/appearance-recognition-catalog';
import {loadServerConfig} from '../config.js';
import {explicitPostgresAuthority} from '../postgres-authority.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {AppearanceRecognitionDeploymentSchema,APPEARANCE_RECOGNITION_DEPLOYMENT_BYTES,type AppearanceRecognitionRuntimeConfig} from './appearance-recognition-config.js';
import {appearanceRecognitionDigest as hash,appearanceRecognitionAgent} from './appearance-recognition-record.js';
import {PostgresAppearanceRecognitionStore} from './appearance-recognition-store.js';
import {PostgresAppearanceRecognitionRead} from './appearance-recognition-read.js';
import {PostgresAppearanceReviewStore} from './appearance-review-store.js';
import {PostgresAppearanceNativeSelection} from './appearance-native-selection.js';

const Configuration=z.strictObject({tenantId:AppearanceRecognitionTaskReferenceSchema.shape.tenantId,databaseUrl:z.string().max(8192),startsEnabled:z.boolean(),deployment:AppearanceRecognitionDeploymentSchema});
/** API ports and declarations only. No queries, DDL, role probe, worker, model session or health request on construction. */
export function createAppearanceRecognitionRuntime(input:AppearanceRecognitionRuntimeConfig,projects:ProjectApplicationOptions):{readonly projectOptions:ProjectApplicationOptions;close():Promise<void>}{
  const config=captureProjectCommand(Configuration,input,'appearance recognition API runtime configuration',APPEARANCE_RECOGNITION_DEPLOYMENT_BYTES+16_384);if(config.tenantId!==projects.tenantId||config.deployment.tenantId!==config.tenantId)throw new Error('Appearance recognition project tenant mismatch');
  const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:config.tenantId,CAMERY_DATABASE_URL:config.databaseUrl}).databaseUrl,method=new MethodRegistry().register(createAppearanceRecognitionMethodPack());
  explicitPostgresAuthority(databaseUrl);
  const profiles=config.deployment.profiles.map(profile=>{const owner=appearanceRecognitionAgent(profile,method),e=profile.execution;return {id:profile.id,label:profile.label??profile.id,description:profile.description??'',profileDigest:hash(profile),method,model:{connectionId:e.connectionId,modeDigest:e.modeDigest,modelIdentity:e.modelIdentity,evidence:e.evidence},reservation:{steps:1,tokens:owner.budget.maxTokens,costMicros:owner.budget.maxCostMicros,currency:owner.budget.currency},pricing:e.pricing??null,availability:'installed_declaration_only',connectionState:'not_probed',actualCost:'not_loaded'};});
  const catalog=captureProjectCommand(AppearanceRecognitionInstalledCatalogSchema,{startsEnabled:config.startsEnabled,profiles},'appearance recognition installed catalog',APPEARANCE_RECOGNITION_CATALOG_BYTES-8192);
  const pool=new Pool({connectionString:databaseUrl,max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});pool.on('error',()=>console.error('Appearance recognition API storage unavailable'));
  const store=new PostgresAppearanceRecognitionStore(pool,{tenantId:config.tenantId,startsEnabled:config.startsEnabled,profiles:config.deployment.profiles}),reader=new PostgresAppearanceRecognitionRead(pool,config.tenantId),find=store.find.bind(store),start=store.start.bind(store),progress=reader.progress.bind(reader),result=reader.result.bind(reader),pending=new Set<Promise<unknown>>();let stopped=false,closing:Promise<void>|undefined;
  const reviews=new PostgresAppearanceReviewStore(pool,config.tenantId),findReview=reviews.find.bind(reviews),review=reviews.review.bind(reviews);
  const native=new PostgresAppearanceNativeSelection(pool,config.tenantId),prepareNative=native.prepare.bind(native),currentNative=native.isCurrent.bind(native),assertNative=native.assertForAdoption.bind(native);
  function accept<T>(execute:()=>Promise<T>):Promise<T>{if(stopped)return Promise.reject(new ProjectApplicationError('STORAGE_FAILED','appearance recognition API host closing'));let promise:Promise<T>;try{promise=Promise.resolve(execute());}catch(problem){return Promise.reject(problem);}pending.add(promise);void promise.then(()=>{pending.delete(promise);},()=>{pending.delete(promise);});return promise;}
  // Owned methods capture input synchronously before their first await. Callback identities cannot be retargeted mid-flight.
  const projectOptions:ProjectApplicationOptions=Object.freeze({...projects,appearanceRecognitionCatalog:catalog,appearanceNative:Object.freeze({isCurrent:(request:Parameters<typeof currentNative>[0])=>accept(()=>currentNative(request)),prepare:(request:Parameters<typeof prepareNative>[0])=>accept(()=>prepareNative(request)),assertForAdoption:(client:Parameters<typeof assertNative>[0],request:Parameters<typeof assertNative>[1])=>accept(()=>assertNative(client,request))}),appearanceRecognitionReview:Object.freeze({find:(key:Parameters<typeof findReview>[0])=>accept(()=>findReview(key)),review:(request:Parameters<typeof review>[0])=>accept(()=>review(request))}),appearanceRecognition:Object.freeze({find:(key:Parameters<typeof find>[0])=>accept(()=>find(key)),start:(request:Parameters<typeof start>[0])=>accept(()=>start(request))}),appearanceRecognitionRead:Object.freeze({progress:(reference:Parameters<typeof progress>[0])=>accept(()=>progress(reference)),result:(query:Parameters<typeof result>[0])=>accept(()=>result(query))})});
  return Object.freeze({projectOptions,close:()=>{if(closing)return closing;stopped=true;closing=Promise.allSettled(pending).then(()=>pool.end());return closing;}});
}
