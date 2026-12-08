import {Pool} from 'pg';
import {PostgresVersionStore} from '@camery/versioning/node';
import {PostgresDevelopmentStore,PostgresDevelopmentIrIdentities} from '@camery/script/node';
import {PostgresOutlineStore,PostgresOutlineIrIdentities} from '@camery/script/outline/node';
import {PostgresScreenplayStore} from '@camery/script/screenplay/node';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import type {ProjectDeploymentConfig} from './config.js';
import {assertOutlineAdoptionAuthority} from './outline-adoption-config.js';
import {ProjectApplication} from './application.js';
import type {ProjectApplicationOptions} from './options.js';
import {OutlineAdoptionApplication} from './outline-adoption-application.js';
import {ScreenplayAdoptionApplication} from './screenplay-adoption-application.js';
import {SharedCandidateApplication} from './shared-candidate-application.js';
import type {SharedCandidateOptions} from './shared-candidate-options.js';
import {PostgresSharedCandidateCatalog} from './shared-candidate-catalog.js';
import {PostgresCandidateSnapshots} from './shared-candidate-snapshots.js';
import {verifySharedCandidateCatalogRole} from './shared-candidate-role.js';
import {verifyScreenplayProjectAdoptionRole} from './screenplay-adoption-role.js';
import {verifySharedProjectAdopterRole,verifySharedProjectReaderRole,verifySharedOutlineAdopterRole} from './shared-candidate-project-role.js';
import {PostgresProjectIdentityStore} from './identity-map.js';
import {PostgresProjectIntents} from './intent-store.js';
import {PostgresProjectReadStore} from './read-store.js';
import {PostgresOutlineProjectIntents} from './outline-intent-store.js';
import {PostgresOutlineCandidateCatalog} from './outline-adoption-catalog.js';
import {PostgresScreenplayProjectIntents} from './screenplay-intent-store.js';
import {PostgresScreenplayAdoptionSource} from './screenplay-adoption-source.js';
import {newProjectObjectId} from './ids.js';
import {verifySharedCandidateConnection} from './shared-candidate-connection-role.js';

export interface SharedCandidateDeployment extends ProjectDeploymentConfig{
  readonly catalogDatabaseUrl:string;
  readonly outlineAdoptionDatabaseUrl?:string;
  readonly screenplayAdoptionDatabaseUrl?:string;
}

/** Internal verified composition only. Installation, grants, authentication routes and the main bootstrap remain external. */
export async function createSharedCandidateRuntime(config:SharedCandidateDeployment,castingSelection?:ProjectApplicationOptions['castingSelection'],appearanceNative?:ProjectApplicationOptions['appearanceNative'],voiceCastingSelection?:ProjectApplicationOptions['voiceCastingSelection'],generationPublication?:ProjectApplicationOptions['generationPublication'],adoptedFrameReuse?:ProjectApplicationOptions['adoptedFrameReuse'],frameAssetSwitch?:ProjectApplicationOptions['frameAssetSwitch']):Promise<{readonly options:SharedCandidateOptions;readonly application:SharedCandidateApplication;close():Promise<void>}>{
  const resources:(()=>Promise<void>)[]=[];let closing:Promise<void>|undefined;
  const close=():Promise<void>=>closing??=Promise.allSettled(resources.map(async stop=>{await stop();})).then(results=>{if(results.some(result=>result.status==='rejected'))throw new Error('Shared candidate runtime shutdown failed');});
  try{
    const captured=snapshotEnvironment(config as unknown as Record<string,string|undefined>,['tenantId','readerDatabaseUrl','adoptionDatabaseUrl','catalogDatabaseUrl','outlineAdoptionDatabaseUrl','screenplayAdoptionDatabaseUrl']);
    const readUrl=(field:string)=>loadServerConfig({CAMERY_TENANT_ID:captured['tenantId'],CAMERY_DATABASE_URL:captured[field]}).databaseUrl;
    const readerDatabaseUrl=readUrl('readerDatabaseUrl'),adoptionDatabaseUrl=readUrl('adoptionDatabaseUrl'),catalogDatabaseUrl=readUrl('catalogDatabaseUrl'),outlineAdoptionDatabaseUrl=captured['outlineAdoptionDatabaseUrl']===undefined?undefined:readUrl('outlineAdoptionDatabaseUrl'),screenplayAdoptionDatabaseUrl=captured['screenplayAdoptionDatabaseUrl']===undefined?undefined:readUrl('screenplayAdoptionDatabaseUrl'),tenantId=captured['tenantId']!;
    const authorities=[readerDatabaseUrl,adoptionDatabaseUrl,catalogDatabaseUrl,...(outlineAdoptionDatabaseUrl?[outlineAdoptionDatabaseUrl]:[]),...(screenplayAdoptionDatabaseUrl?[screenplayAdoptionDatabaseUrl]:[])];
    // The existing strict parser also rejects query parameters which could override host, user, database or schema authority.
    for(let index=0;index<authorities.length;index++)for(let other=index+1;other<authorities.length;other++)assertOutlineAdoptionAuthority(authorities[index]!,authorities[other]!);
    // Every connection excludes user schemas, including verifier SELECTs that can otherwise invoke a shadowed SECURITY INVOKER operator.
    const poolFor=async(connectionString:string)=>{const pool=new Pool({connectionString,options:'-c search_path=pg_catalog',max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});resources.push(async()=>{await pool.end();});pool.on('error',()=>console.error('Shared candidate database connection unavailable'));await verifySharedCandidateConnection(pool);return pool;};
    const catalogPool=await poolFor(catalogDatabaseUrl);await verifySharedCandidateCatalogRole(catalogPool);
    const snapshotsPool=await poolFor(adoptionDatabaseUrl);await verifySharedProjectAdopterRole(snapshotsPool,{castingSelection:!!castingSelection,appearanceNative:!!appearanceNative,voiceCastingSelection:!!voiceCastingSelection});
    const identityPool=await poolFor(readerDatabaseUrl);await verifySharedProjectReaderRole(identityPool);
    const identities=new PostgresProjectIdentityStore(identityPool),versions=new PostgresVersionStore(snapshotsPool),intents=new PostgresProjectIntents(snapshotsPool),development=new PostgresDevelopmentStore(snapshotsPool),workbench=new ProjectApplication({tenantId,identities,versions,intents,reads:new PostgresProjectReadStore(snapshotsPool),development:{store:development,identities:new PostgresDevelopmentIrIdentities(snapshotsPool,development,newProjectObjectId)},newId:newProjectObjectId,...(castingSelection?{castingSelection}:{}),...(appearanceNative?{appearanceNative}:{}),...(voiceCastingSelection?{voiceCastingSelection}:{}),...(generationPublication?{generationPublication}:{}),...(adoptedFrameReuse?{adoptedFrameReuse}:{}),...(frameAssetSwitch?{frameAssetSwitch}:{})});
    let outline:OutlineAdoptionApplication|undefined,screenplay:ScreenplayAdoptionApplication|undefined;
    if(outlineAdoptionDatabaseUrl){const sourcePool=await poolFor(outlineAdoptionDatabaseUrl);await verifySharedOutlineAdopterRole(sourcePool);const source=new PostgresOutlineStore(sourcePool);outline=new OutlineAdoptionApplication({tenantId,identities,versions:new PostgresVersionStore(sourcePool),intents:new PostgresOutlineProjectIntents(sourcePool),catalog:new PostgresOutlineCandidateCatalog(sourcePool),outline:{store:source,identities:new PostgresOutlineIrIdentities(sourcePool,source,newProjectObjectId)},newId:newProjectObjectId});}
    if(screenplayAdoptionDatabaseUrl){const sourcePool=await poolFor(screenplayAdoptionDatabaseUrl);await verifyScreenplayProjectAdoptionRole(sourcePool);const source=new PostgresOutlineStore(sourcePool),scripts=new PostgresScreenplayStore(sourcePool,source);screenplay=new ScreenplayAdoptionApplication({tenantId,identities,versions:new PostgresVersionStore(sourcePool),intents:new PostgresScreenplayProjectIntents(sourcePool),source:new PostgresScreenplayAdoptionSource({pool:sourcePool,scripts,outline:source}),scripts,newId:newProjectObjectId});}
    const options:SharedCandidateOptions=Object.freeze({tenantId,identities,versions,catalog:new PostgresSharedCandidateCatalog(catalogPool),snapshots:new PostgresCandidateSnapshots(snapshotsPool),workbench,workbenchReceipts:intents,...(outline?{outline}:{}),...(screenplay?{screenplay}:{})});
    return Object.freeze({options,application:new SharedCandidateApplication(options),close});
  }catch{await close().catch(()=>{});throw new Error('Shared candidate runtime startup failed');}
}
