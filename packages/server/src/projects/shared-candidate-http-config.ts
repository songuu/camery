import {snapshotEnvironment,readRuntimeConfig} from '../secret-config.js';
import type {ProjectDeploymentConfig} from './config.js';
import type {SharedCandidateDeployment} from './shared-candidate-runtime.js';

/** Configuration only; the existing shared runtime remains responsible for real source authority. */
export async function readSharedCandidateHttpConfig(env:Record<string,string|undefined>,projects:ProjectDeploymentConfig|null):Promise<{deployment:SharedCandidateDeployment;preparationsEnabled:boolean;decisionsEnabled:boolean;screenplayFinalizationEnabled:boolean}|null>{
  const values=snapshotEnvironment(env,['CAMERY_TENANT_ID','CAMERY_SHARED_CANDIDATES_ENABLED','CAMERY_SHARED_CANDIDATES_PREPARATIONS_ENABLED','CAMERY_SHARED_CANDIDATES_DECISIONS_ENABLED','CAMERY_SCREENPLAY_FINALIZATION_ENABLED',...['CATALOG','OUTLINE','SCREENPLAY'].flatMap(source=>[`CAMERY_SHARED_CANDIDATES_${source}_DATABASE_URL`,`CAMERY_SHARED_CANDIDATES_${source}_DATABASE_URL_FILE`])]);
  const enabled=values['CAMERY_SHARED_CANDIDATES_ENABLED']??'0';if(enabled==='0')return null;if(enabled!=='1')throw new Error('Invalid shared candidates configuration');
  const preparations=values['CAMERY_SHARED_CANDIDATES_PREPARATIONS_ENABLED']??'0';if(preparations!=='0'&&preparations!=='1')throw new Error('Invalid shared candidates preparations configuration');
  const decisions=values['CAMERY_SHARED_CANDIDATES_DECISIONS_ENABLED']??'0';if(decisions!=='0'&&decisions!=='1')throw new Error('Invalid shared candidates decisions configuration');
  const screenplayFinalization=values['CAMERY_SCREENPLAY_FINALIZATION_ENABLED']??'0';if(screenplayFinalization!=='0'&&screenplayFinalization!=='1')throw new Error('Invalid screenplay finalization configuration');
  if(!projects||projects.tenantId!==values['CAMERY_TENANT_ID'])throw new Error('Shared candidates require matching ProjectHost');
  const database=async(source:string,required=false)=>{
    const url=values[`CAMERY_SHARED_CANDIDATES_${source}_DATABASE_URL`],file=values[`CAMERY_SHARED_CANDIDATES_${source}_DATABASE_URL_FILE`];
    if(!required&&url===undefined&&file===undefined)return undefined;
    const parsed=await readRuntimeConfig({CAMERY_TENANT_ID:projects.tenantId,CAMERY_DATABASE_URL:url,CAMERY_DATABASE_URL_FILE:file});return parsed.databaseUrl;
  };
  const catalogDatabaseUrl=await database('CATALOG',true),outlineAdoptionDatabaseUrl=await database('OUTLINE'),screenplayAdoptionDatabaseUrl=await database('SCREENPLAY');
  return Object.freeze({deployment:Object.freeze({...projects,catalogDatabaseUrl:catalogDatabaseUrl!,...(outlineAdoptionDatabaseUrl?{outlineAdoptionDatabaseUrl}:{}),...(screenplayAdoptionDatabaseUrl?{screenplayAdoptionDatabaseUrl}:{})}),preparationsEnabled:preparations==='1',decisionsEnabled:decisions==='1',screenplayFinalizationEnabled:screenplayFinalization==='1'});
}
