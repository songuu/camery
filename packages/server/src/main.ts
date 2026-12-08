import { Pool } from 'pg';
import { PostgresSessionStore, verifyRuntimeRole } from '@camery/access/node';
import { createApplication } from './app.js';
import { readRuntimeConfig } from './secret-config.js';
import { releaseResources } from './shutdown.js';
import { PostgresBibleStore,PostgresBibleCatalog,verifyBibleRuntimeRole } from '@camery/bible/node';
import { PostgresDurableStore } from '@camery/durable';
import { readBibleConfig } from './bible-config.js';
import { createBibleModelRuntime } from './bible-runtime.js';
import { verifyBibleTaskRuntimeRole } from './bible-task-role.js';
import type { BibleApiOptions } from './bible-options.js';
import { loadApplicationFeatures } from './features.js';
import { PostgresDocumentStore, PostgresScriptStore, verifyIngestRuntimeRole } from '@camery/ingest/node';
import { PostgresDevelopmentStore,PostgresDevelopmentCatalog,PostgresDevelopmentBriefCatalog,verifyDevelopmentRuntimeRole } from '@camery/script/node';
import { readDevelopmentConfig } from './development-config.js';
import { createDevelopmentModelRuntime } from './development-runtime.js';
import { verifyDevelopmentTaskRuntimeRole } from './development-task-role.js';
import type { DevelopmentApiOptions } from './development-options.js';
import { PostgresOutlineStore,PostgresOutlineCatalog,PostgresOutlineBriefCatalog,PostgresOutlineSourceCatalog,verifyOutlineRuntimeRole } from '@camery/script/outline/node';
import { readOutlineConfig } from './outline-config.js';
import { createOutlineModelRuntime } from './outline-runtime.js';
import { verifyOutlineTaskRuntimeRole } from './outline-task-role.js';
import type { OutlineApiOptions } from './outline-options.js';
import {readProjectConfig} from './projects/config.js';
import {createProjectRuntime} from './projects/runtime.js';
import {readAnchorCastingConfig} from './anchors/casting-config.js';
import {createAnchorCastingRuntime} from './anchors/casting-runtime.js';
import {readAppearanceRecognitionConfig} from './anchors/appearance-recognition-config.js';
import {createAppearanceRecognitionRuntime} from './anchors/appearance-recognition-runtime.js';
import {readVoiceCastingConfig} from './anchors/voice-casting-config.js';
import {createVoiceCastingRuntime} from './anchors/voice-casting-runtime.js';
import {readOutlineAdoptionConfig,resolveOutlineAdoptionDeployment} from './projects/outline-adoption-config.js';
import {createOutlineAdoptionRuntime} from './projects/outline-adoption-runtime.js';
import {readCrewConfig,createCrewRuntime} from './crew/runtime.js';
import {readCrewBudgetConfig,createCrewBudgetRuntime} from './crew/budget-runtime.js';
import {readLineCommentsConfig,createLineCommentsRuntime} from './comments/runtime.js';
import {readSharedCandidateHttpConfig} from './projects/shared-candidate-http-config.js';
import {createSharedCandidateRuntime} from './projects/shared-candidate-runtime.js';
import {readEditorialConfig,createEditorialRuntime} from './editorial/runtime.js';
import {readContinuityNativeConfig} from './projects/continuity-adoption-config.js';
import {createContinuityNativeRuntime} from './projects/continuity-adoption-runtime.js';
import {readTrendReaderConfig,createTrendReaderRuntime} from './trends/reader-runtime.js';
import {readTrendIntakeHttpConfig,createTrendIntakeHttpRuntime} from './intake/http-runtime.js';
import {readTrendReviewStartConfig,createTrendReviewStartRuntime} from './trends/review-start-runtime.js';
import {loadChapterWorkerContent} from './worker-content.js';
import {readScreenplayLaunchConfig,createScreenplayLaunchRuntime} from './screenplay-launch-runtime.js';
import {readAdaptationProductionReadConfig,createAdaptationProductionReadRuntime} from './adaptation-production-read-runtime.js';
import {readAdaptationProductionStartConfig,createAdaptationProductionStartRuntime} from './adaptation-production-start-runtime.js';
import {readQualityLaunchConfig,createQualityLaunchRuntime} from './quality-launch-runtime.js';
import {readComplianceLaunchConfig,createComplianceLaunchRuntime} from './compliance-launch-runtime.js';
import {readGenerationConfig} from './integrations/generation-config.js';
import {createGenerationRuntime} from './integrations/generation-runtime.js';

// Migration and token issuance require a separate trusted installation identity.
let pool: Pool | undefined;
let biblePool:Pool|undefined;let taskPool:Pool|undefined;
let developmentPool:Pool|undefined;let developmentTaskPool:Pool|undefined;
let outlinePool:Pool|undefined;let outlineTaskPool:Pool|undefined;
let projectsHost:Awaited<ReturnType<typeof createProjectRuntime>>|undefined;
let anchorCastingHost:ReturnType<typeof createAnchorCastingRuntime>|undefined;
let appearanceRecognitionHost:ReturnType<typeof createAppearanceRecognitionRuntime>|undefined;
let voiceCastingHost:ReturnType<typeof createVoiceCastingRuntime>|undefined;
let outlineAdoptionHost:Awaited<ReturnType<typeof createOutlineAdoptionRuntime>>|undefined;
let app: Awaited<ReturnType<typeof createApplication>> | undefined;
let crewHost:ReturnType<typeof createCrewRuntime>|undefined;
let crewBudgetHost:ReturnType<typeof createCrewBudgetRuntime>|undefined;
let lineCommentsHost:ReturnType<typeof createLineCommentsRuntime>|undefined;
let sharedCandidatesHost:Awaited<ReturnType<typeof createSharedCandidateRuntime>>|undefined;
let editorialHost:ReturnType<typeof createEditorialRuntime>|undefined;
let continuityNativeHost:ReturnType<typeof createContinuityNativeRuntime>|undefined;
let trendReaderHost:ReturnType<typeof createTrendReaderRuntime>|undefined;
let trendIntakeHttpHost:ReturnType<typeof createTrendIntakeHttpRuntime>|undefined;
let trendReviewStartHost:Awaited<ReturnType<typeof createTrendReviewStartRuntime>>|undefined;
let screenplayLaunchHost:ReturnType<typeof createScreenplayLaunchRuntime>|undefined;
let adaptationProductionReadHost:ReturnType<typeof createAdaptationProductionReadRuntime>|undefined;
let adaptationProductionStartHost:ReturnType<typeof createAdaptationProductionStartRuntime>|undefined;
let qualityLaunchHost:ReturnType<typeof createQualityLaunchRuntime>|undefined;
let complianceLaunchHost:ReturnType<typeof createComplianceLaunchRuntime>|undefined;
let generationHost:ReturnType<typeof createGenerationRuntime>|undefined;
const close=()=>releaseResources([()=>app?.close(),()=>generationHost?.close(),()=>trendIntakeHttpHost?.close(),()=>pool?.end(),()=>biblePool?.end(),()=>taskPool?.end(),()=>developmentPool?.end(),()=>developmentTaskPool?.end(),()=>outlinePool?.end(),()=>outlineTaskPool?.end(),()=>voiceCastingHost?.close(),()=>appearanceRecognitionHost?.close(),()=>anchorCastingHost?.close(),()=>projectsHost?.close(),()=>outlineAdoptionHost?.close(),()=>crewHost?.close(),()=>crewBudgetHost?.close(),()=>lineCommentsHost?.close(),()=>sharedCandidatesHost?.close(),()=>editorialHost?.close(),()=>continuityNativeHost?.close(),()=>trendReaderHost?.close(),()=>screenplayLaunchHost?.close(),()=>adaptationProductionReadHost?.close(),()=>adaptationProductionStartHost?.close(),()=>qualityLaunchHost?.close(),()=>complianceLaunchHost?.close(),()=>trendReviewStartHost?.close()]);
try {
  const features = loadApplicationFeatures(process.env);
  const [config,bibleConfig,developmentConfig,outlineConfig,projectConfig,adoptionConfig,intakeHttpConfig] = await Promise.all([readRuntimeConfig(process.env),readBibleConfig(process.env),readDevelopmentConfig(process.env),readOutlineConfig(process.env),readProjectConfig(process.env),readOutlineAdoptionConfig(process.env),readTrendIntakeHttpConfig(process.env)]);
  const adoptionDeployment=resolveOutlineAdoptionDeployment(adoptionConfig,projectConfig,outlineConfig);
  if(intakeHttpConfig){if(intakeHttpConfig.tenantId!==config.tenantId)throw new Error('Trend intake HTTP tenant mismatch');trendIntakeHttpHost=createTrendIntakeHttpRuntime(intakeHttpConfig);}
  const crewConfig=await readCrewConfig(process.env);if(crewConfig){if(crewConfig.tenantId!==config.tenantId)throw new Error('Crew tenant mismatch');const content=await loadChapterWorkerContent(crewConfig.contentDirectory);crewHost=createCrewRuntime(crewConfig,content.agents);}
  if(adoptionDeployment&&adoptionDeployment.tenantId!==config.tenantId)throw new Error('Outline adoption tenant mismatch');
  pool = new Pool({ connectionString: config.databaseUrl, max: 4, connectionTimeoutMillis: 5000, query_timeout: 5000 });
  pool.on('error', () => { console.error('API database connection unavailable'); });
  await verifyRuntimeRole(pool);
  if (features.sourceImports) await verifyIngestRuntimeRole(pool);
  if(projectConfig){if(projectConfig.tenantId!==config.tenantId)throw new Error('Project tenant mismatch');projectsHost=await createProjectRuntime(projectConfig);}
  const anchorCastingConfig=await readAnchorCastingConfig(process.env,projectConfig);
  if(anchorCastingConfig){if(!projectsHost||anchorCastingConfig.tenantId!==config.tenantId)throw new Error('Anchor casting requires same-tenant Project runtime');anchorCastingHost=createAnchorCastingRuntime(anchorCastingConfig,projectsHost.options);}
  const appearanceRecognitionConfig=await readAppearanceRecognitionConfig(process.env,projectConfig);
  if(appearanceRecognitionConfig){if(!projectsHost||appearanceRecognitionConfig.tenantId!==config.tenantId)throw new Error('Appearance recognition requires same-tenant Project runtime');appearanceRecognitionHost=createAppearanceRecognitionRuntime(appearanceRecognitionConfig,anchorCastingHost?.projectOptions??projectsHost.options);}
  const voiceCastingConfig=await readVoiceCastingConfig(process.env,projectConfig);
  if(voiceCastingConfig){if(!projectsHost||voiceCastingConfig.tenantId!==config.tenantId)throw new Error('Voice casting requires same-tenant Project runtime');voiceCastingHost=createVoiceCastingRuntime(voiceCastingConfig,appearanceRecognitionHost?.projectOptions??anchorCastingHost?.projectOptions??projectsHost.options);}
  const lineCommentsConfig=await readLineCommentsConfig(process.env);
  const generationConfig=await readGenerationConfig(process.env,projectConfig);
  if(generationConfig){if(!projectsHost)throw new Error('Generation requires Project runtime');generationHost=createGenerationRuntime(generationConfig,voiceCastingHost?.projectOptions??appearanceRecognitionHost?.projectOptions??anchorCastingHost?.projectOptions??projectsHost.options);}
  if(lineCommentsConfig){if(lineCommentsConfig.tenantId!==config.tenantId)throw new Error('Line comments tenant mismatch');if(!projectsHost)throw new Error('Line comments require ProjectHost');lineCommentsHost=createLineCommentsRuntime(lineCommentsConfig,projectsHost.options);}
  const sharedCandidatesConfig=await readSharedCandidateHttpConfig(process.env,projectConfig);
  if(sharedCandidatesConfig){if(sharedCandidatesConfig.deployment.tenantId!==config.tenantId)throw new Error('Shared candidates tenant mismatch');sharedCandidatesHost=await createSharedCandidateRuntime(sharedCandidatesConfig.deployment,anchorCastingHost?.projectOptions.castingSelection,appearanceRecognitionHost?.projectOptions.appearanceNative,voiceCastingHost?.projectOptions.voiceCastingSelection,generationHost?.projectOptions.generationPublication,generationHost?.projectOptions.adoptedFrameReuse,generationHost?.projectOptions.frameAssetSwitch);}
  const editorialConfig=await readEditorialConfig(process.env);if(editorialConfig){if(editorialConfig.tenantId!==config.tenantId)throw new Error('Editorial reader tenant mismatch');editorialHost=createEditorialRuntime(editorialConfig);}
  const launchConfig=await readScreenplayLaunchConfig(process.env);if(launchConfig){if(!projectsHost||launchConfig.tenantId!==config.tenantId)throw new Error('Screenplay launch requires same-tenant Project runtime');screenplayLaunchHost=createScreenplayLaunchRuntime(launchConfig);}
  const adaptationProductionReadConfig=await readAdaptationProductionReadConfig(process.env);if(adaptationProductionReadConfig){if(adaptationProductionReadConfig.tenantId!==config.tenantId)throw new Error('Adaptation production reader tenant mismatch');adaptationProductionReadHost=createAdaptationProductionReadRuntime(adaptationProductionReadConfig);}
  const adaptationProductionStartConfig=await readAdaptationProductionStartConfig(process.env);if(adaptationProductionStartConfig){if(adaptationProductionStartConfig.tenantId!==config.tenantId)throw new Error('Adaptation production start tenant mismatch');adaptationProductionStartHost=createAdaptationProductionStartRuntime(adaptationProductionStartConfig);}
  const qualityLaunchConfig=await readQualityLaunchConfig(process.env);if(qualityLaunchConfig){if(qualityLaunchConfig.tenantId!==config.tenantId)throw new Error('Quality launch tenant mismatch');qualityLaunchHost=createQualityLaunchRuntime(qualityLaunchConfig);}
  const complianceLaunchConfig=await readComplianceLaunchConfig(process.env);if(complianceLaunchConfig){if(complianceLaunchConfig.tenantId!==config.tenantId)throw new Error('Compliance launch tenant mismatch');complianceLaunchHost=createComplianceLaunchRuntime(complianceLaunchConfig);}
  const continuityConfig=await readContinuityNativeConfig(process.env,projectConfig,editorialConfig);
  if(continuityConfig){if(!projectsHost||!editorialHost)throw new Error('Continuity native requires project and editorial runtimes');continuityNativeHost=createContinuityNativeRuntime(continuityConfig,projectsHost.options,editorialHost.options);}
  const trendReaderConfig=await readTrendReaderConfig(process.env);if(trendReaderConfig){if(trendReaderConfig.tenantId!==config.tenantId)throw new Error('Trend reader tenant mismatch');trendReaderHost=createTrendReaderRuntime(trendReaderConfig);}
  const trendReviewStartConfig=await readTrendReviewStartConfig(process.env);if(trendReviewStartConfig){if(trendReviewStartConfig.tenantId!==config.tenantId)throw new Error('Trend review start tenant mismatch');trendReviewStartHost=await createTrendReviewStartRuntime(trendReviewStartConfig,projectsHost?.options,sharedCandidatesHost?.application,trendReaderHost?.options);}
  const crewBudgetConfig=await readCrewBudgetConfig(process.env);if(crewBudgetConfig){if(crewBudgetConfig.tenantId!==config.tenantId)throw new Error('Crew budget tenant mismatch');crewBudgetHost=createCrewBudgetRuntime(crewBudgetConfig);}
  if(adoptionDeployment)outlineAdoptionHost=await createOutlineAdoptionRuntime(adoptionDeployment);
  let bibles:BibleApiOptions|undefined;
  if(bibleConfig){
    if(bibleConfig.tenantId!==config.tenantId)throw new Error('Bible tenant mismatch');
    biblePool=new Pool({connectionString:bibleConfig.bibleDatabaseUrl,max:4,connectionTimeoutMillis:5000,query_timeout:5000});
    taskPool=new Pool({connectionString:bibleConfig.taskDatabaseUrl,max:4,connectionTimeoutMillis:5000,query_timeout:5000});
    biblePool.on('error',()=>console.error('Bible source connection unavailable'));
    taskPool.on('error',()=>console.error('Bible task connection unavailable'));
    await verifyBibleRuntimeRole(biblePool);await verifyBibleTaskRuntimeRole(taskPool);
    bibles={store:new PostgresBibleStore(biblePool),catalog:new PostgresBibleCatalog(biblePool),tasks:new PostgresDurableStore(taskPool),presetFor:createBibleModelRuntime(bibleConfig).presetFor};
  }
  let development:DevelopmentApiOptions|undefined;
  if(developmentConfig){
    if(developmentConfig.tenantId!==config.tenantId)throw new Error('Development tenant mismatch');
    developmentPool=new Pool({connectionString:developmentConfig.developmentDatabaseUrl,max:4,connectionTimeoutMillis:5000,query_timeout:5000});
    developmentTaskPool=new Pool({connectionString:developmentConfig.taskDatabaseUrl,max:4,connectionTimeoutMillis:5000,query_timeout:5000});
    developmentPool.on('error',()=>console.error('Development storage connection unavailable'));
    developmentTaskPool.on('error',()=>console.error('Development task connection unavailable'));
    await verifyDevelopmentRuntimeRole(developmentPool);await verifyDevelopmentTaskRuntimeRole(developmentTaskPool);
    development={store:new PostgresDevelopmentStore(developmentPool),catalog:new PostgresDevelopmentCatalog(developmentPool),briefs:new PostgresDevelopmentBriefCatalog(developmentPool),tasks:new PostgresDurableStore(developmentTaskPool),presetFor:createDevelopmentModelRuntime(developmentConfig).presetFor,formalAdoption:!!projectsHost};
  }
  let outlines:OutlineApiOptions|undefined;
  if(outlineConfig){
    if(outlineConfig.tenantId!==config.tenantId)throw new Error('Outline tenant mismatch');
    outlinePool=new Pool({connectionString:outlineConfig.outlineDatabaseUrl,max:4,connectionTimeoutMillis:5000,query_timeout:5000});
    outlineTaskPool=new Pool({connectionString:outlineConfig.taskDatabaseUrl,max:4,connectionTimeoutMillis:5000,query_timeout:5000});
    outlinePool.on('error',()=>console.error('Outline storage connection unavailable'));outlineTaskPool.on('error',()=>console.error('Outline task connection unavailable'));
    await verifyOutlineRuntimeRole(outlinePool);await verifyOutlineTaskRuntimeRole(outlineTaskPool);
    outlines={store:new PostgresOutlineStore(outlinePool),catalog:new PostgresOutlineCatalog(outlinePool),briefs:new PostgresOutlineBriefCatalog(outlinePool),sources:new PostgresOutlineSourceCatalog(outlinePool),tasks:new PostgresDurableStore(outlineTaskPool),presetFor:createOutlineModelRuntime(outlineConfig).presetFor};
  }
  app = await createApplication({ tenantId: config.tenantId, store: new PostgresSessionStore(pool),
    ...(features.sourceImports ? { sources: { novels: new PostgresDocumentStore(pool), scripts: new PostgresScriptStore(pool) } } : {}),
    ...(bibles?{bibles}:{}),
    ...(development?{development}:{}),
    ...(outlines?{outlines}:{}),
    ...(crewHost?{crew:crewHost.options}:{}),
    ...(crewBudgetHost?{crewBudgets:crewBudgetHost.options}:{}),
    ...(lineCommentsHost?{lineComments:lineCommentsHost.options}:{}),
    ...(sharedCandidatesHost?{sharedCandidates:{...sharedCandidatesHost.options,preparationsEnabled:sharedCandidatesConfig!.preparationsEnabled,decisionsEnabled:sharedCandidatesConfig!.decisionsEnabled,screenplayFinalizationEnabled:sharedCandidatesConfig!.screenplayFinalizationEnabled}}:{}),
    ...(editorialHost?{editorial:editorialHost.options}:{}),
    ...(screenplayLaunchHost?{screenplayLaunch:screenplayLaunchHost.options}:{}),
    ...(adaptationProductionReadHost?{adaptationProduction:adaptationProductionReadHost.options}:{}),
    ...(adaptationProductionStartHost?{adaptationProductionStart:{...adaptationProductionStartHost.options,biblePresetFor:bibles?.presetFor??(()=>null),outlinePresetFor:outlines?.presetFor??(()=>null)}}:{}),
    ...(qualityLaunchHost?{qualityLaunch:qualityLaunchHost.options}:{}),
    ...(complianceLaunchHost?{complianceLaunch:complianceLaunchHost.options}:{}),
    ...(continuityNativeHost?{continuityNative:continuityNativeHost.options}:{}),
    ...(trendIntakeHttpHost?{trendIntake:trendIntakeHttpHost.options}:{}),
    ...(trendReaderHost?{trendReader:trendReaderHost.options}:{}),
    ...(trendReviewStartHost?{trendReviewStart:trendReviewStartHost.options}:{}),
    ...(projectsHost?{projects:generationHost?.projectOptions??voiceCastingHost?.projectOptions??appearanceRecognitionHost?.projectOptions??anchorCastingHost?.projectOptions??projectsHost.options}:{}),
    ...(anchorCastingHost?{anchorCasting:anchorCastingHost.options}:{}),
    ...(voiceCastingHost?{voiceCasting:voiceCastingHost.options}:{}),
    ...(outlineAdoptionHost?{outlineAdoption:outlineAdoptionHost.adoptionOptions,outlineFormal:outlineAdoptionHost.formalOptions}:{}),
    ...(features.frontendDirectory === undefined ? {} : { frontendDirectory: features.frontendDirectory }) });
  await app.listen(config.port, config.host);
  generationHost?.start();
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    generationHost?.stopAccepting();
    if (!await close()) { console.error('API shutdown failed'); process.exitCode = 1; }
  };
  process.once('SIGINT', () => { void stop(); }); process.once('SIGTERM', () => { void stop(); });
  console.log(`Camery API listening on ${config.host}:${config.port}`);
} catch {
  console.error('API startup failed; check tenant, database and restricted runtime role');
  generationHost?.stopAccepting();
  await close();
  process.exitCode = 1;
}
