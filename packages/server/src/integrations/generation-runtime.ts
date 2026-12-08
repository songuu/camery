import {Pool} from 'pg';
import {DurableWorker,PostgresDurableStore} from '@camery/durable';
import {ModelModeRegistry} from '@camery/model-modes';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {createModeCapabilities} from '../projects/model-capabilities.js';
import {newProjectObjectId} from '../projects/ids.js';
import {PostgresWorkbenchDraftStore} from '../workbench/draft-store.js';
import {PostgresWorkbenchGenerationLinks} from '../workbench/generation-link-store.js';
import {PostgresWorkbenchLayoutStore} from '../workbench/layout-store.js';
import {PostgresWorkbenchDraftCandidates} from '../workbench/draft-candidates.js';
import {PostgresWorkbenchDraftLifecycle} from '../workbench/draft-lifecycle.js';
import {LocalCastingReferenceFiles} from '../anchors/casting-reference-files.js';
import {FfprobeCastingImageProbe} from '../anchors/casting-image-probe.js';
import {GenerationDeploymentSchema,GENERATION_DEPLOYMENT_BYTES,type GenerationRuntimeConfig} from './generation-config.js';
import {generationCapture,generationDigest,GenerationError} from './generation-data.js';
import {createGenerationConnections} from './generation-connections.js';
import {createGenerationServices} from './generation-services.js';
import {PostgresGenerationResources} from './generation-resources.js';
import {PostgresGenerationExecutionSource} from './generation-execution-source.js';
import {mergeGenerationModeCapabilities} from './generation-mode-capabilities.js';
import {recoverRecordedGenerationSubmission} from './generation-recovery.js';
import {PostgresGenerationPublication} from './generation-publication.js';
import {LocalCastingMaterializationFiles} from '../anchors/casting-materialization-files.js';
import {AdoptedFrameMediaReader} from '../projects/adopted-frame-media.js';
import {CueAudioMediaReader} from '../projects/cue-audio-media.js';
import {TakeVideoMediaReader} from '../projects/take-video-media.js';
import {AdoptedFrameReuse} from '../projects/adopted-frame-reuse.js';
import {FrameAssetSwitch} from '../projects/frame-asset-switch.js';
import {cancellationInstalled} from './generation-cancellation-data.js';
import {WorkbenchDraftKeySchema} from '@camery/ir/workbench-author-types';
import {StableId} from '@camery/ir';
import {z} from 'zod';

const Candidate=z.strictObject({generation_id:StableId,project_id:WorkbenchDraftKeySchema,subject_id:WorkbenchDraftKeySchema});
/** Default feature runtime. Construction is inert; start is explicit, and shutdown awaits accepted tasks before closing its owned pool. */
export function createGenerationRuntime(input:GenerationRuntimeConfig,projects:ProjectApplicationOptions){
  const config=generationCapture(GenerationDeploymentSchema,input.deployment,GENERATION_DEPLOYMENT_BYTES);if(config.tenantId!==projects.tenantId)throw new GenerationError('CONFLICT','generation runtime project tenant');
  const registry=new ModelModeRegistry();for(const mode of config.modes)registry.register(mode);
  const connections=createGenerationConnections({configuration:config.connections,workflows:input.workflows,modes:registry}),pool=new Pool({connectionString:input.databaseUrl,options:'-c search_path=pg_catalog',max:6,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});pool.on('error',()=>console.error('Generation storage connection unavailable'));
  try{
    const drafts=new PostgresWorkbenchDraftStore(pool),links=new PostgresWorkbenchGenerationLinks(pool,drafts),bindings=config.connections.connections.map(row=>({projectKeys:row.projectKeys,label:row.mode.id,description:'Installed ComfyUI frame mode',mode:row.mode})),installed=createModeCapabilities(config.tenantId,generationDigest({modes:config.modes,bindings},GENERATION_DEPLOYMENT_BYTES),bindings,registry),modes=mergeGenerationModeCapabilities(projects.modeCapabilities,installed);
    const base:ProjectApplicationOptions=Object.freeze({...projects,workbenchDrafts:drafts,workbenchGenerationLinks:links,workbenchLayouts:new PostgresWorkbenchLayoutStore(pool),workbenchDraftCandidates:new PostgresWorkbenchDraftCandidates(pool,drafts),workbenchDraftLifecycle:new PostgresWorkbenchDraftLifecycle(pool,drafts),modeCapabilities:modes}),source=new PostgresGenerationExecutionSource(pool,base),resources=new PostgresGenerationResources(pool,connections,config.budget);
    let recoveryAvailable=()=>false;
    const services=createGenerationServices({pool,recovery:{available:()=>recoveryAvailable(),assertRecordedResume:resources.assertRecordedResume.bind(resources)},installedConnections:connections,configuration:config.connections,workflows:input.workflows,modes:registry,ledger:{workflow:config.workflow,newId:newProjectObjectId,now:()=>new Date().toISOString(),preparationTtlMs:config.preparationTtlMs,admit:resources.admit.bind(resources)},links,files:new LocalCastingReferenceFiles(config.referenceFiles),probe:new FfprobeCastingImageProbe(config.imageProbe),limits:config.limits,gates:({execution})=>({acquireResources:(frame,lease,signal)=>resources.acquire(execution,frame,lease,signal),releaseResources:(frame,progress,lease,signal)=>resources.release(execution,frame,progress,lease,signal),async beforeSubmit(frame,lease,signal){await resources.assertActive(execution,frame,lease,signal);await source.assertCurrent(frame,signal);},beforeObserve:(frame,lease,_remote,signal)=>resources.assertActive(execution,frame,lease,signal)})});
    const journal=new PostgresDurableStore(pool),worker=new DurableWorker(journal,{leaseMs:config.worker.leaseMs,runTimeoutMs:config.worker.runTimeoutMs,retryDelayMs:config.worker.pollMs,maxSteps:1000});worker.register(services.workflow);
    const relay=services.relay(journal,config.worker.id,60000),projectKeys=[...new Set(config.connections.connections.flatMap(row=>row.projectKeys))];let closing=false,started=false,timer:ReturnType<typeof setTimeout>|undefined,pending:Promise<void>|undefined,archivePending:Promise<void>|undefined,closed:Promise<void>|undefined;
    recoveryAvailable=()=>started&&!closing&&config.worker.enabled;
    const scope=(row:z.infer<typeof Candidate>)=>({tenantId:config.tenantId,projectId:row.project_id,authorId:row.subject_id});
    async function candidate(kind:'recovery'|'execution'|'settlement'|'outbox'|'terminal'|'archive'|'cancel_observation'){
      if(kind==='cancel_observation'&&!await cancellationInstalled(pool))return null;
      const condition=kind==='cancel_observation'?`a.state='held' AND t.fence<2147483646 AND t.status='succeeded' AND t.output->>'state'='observation_limit_reached' AND EXISTS(SELECT 1 FROM camery_integrations.generation_cancellations c WHERE c.tenant_id=j.tenant_id AND c.project_id=j.project_id AND c.subject_id=j.subject_id AND c.generation_id=j.generation_id AND c.record->>'disposition'='requested_remote_unconfirmed') AND EXISTS(SELECT 1 FROM camery_integrations.operation_progress p WHERE p.tenant_id=j.tenant_id AND p.project_id=j.project_id AND p.operation_id=j.operation_id AND p.record->>'state' IN ('submitted','unknown') AND p.record->>'remoteId' IS NOT NULL)`:
        kind==='recovery'?`t.status='reconciling' AND EXISTS(SELECT 1 FROM camery_integrations.operation_events e WHERE e.tenant_id=j.tenant_id AND e.project_id=j.project_id AND e.operation_id=j.operation_id AND e.event_key='generation.submit.receipt' AND ((e.record->>'remoteId') IS NOT NULL OR e.record->>'state' IN ('not_sent','rejected')))`:
        kind==='archive'?`EXISTS(SELECT 1 FROM camery_integrations.operation_progress p WHERE p.tenant_id=j.tenant_id AND p.project_id=j.project_id AND p.operation_id=j.operation_id AND p.record->>'state'='remote_succeeded') AND NOT EXISTS(SELECT 1 FROM camery_integrations.output_manifests m WHERE m.tenant_id=j.tenant_id AND m.project_id=j.project_id AND m.generation_id=j.generation_id AND (m.complete OR m.retry_at>clock_timestamp() OR m.lease_until>clock_timestamp()))`:
        kind==='terminal'?`t.status IN ('succeeded','failed','cancelled') AND EXISTS(SELECT 1 FROM camery_integrations.provider_permits pp JOIN camery_integrations.operation_progress p ON p.tenant_id=pp.tenant_id AND p.project_id=pp.project_id AND p.operation_id=pp.operation_id WHERE pp.tenant_id=j.tenant_id AND pp.task_id=j.planned_task_id AND pp.state='held' AND p.record->>'state' IN ('remote_succeeded','remote_failed'))`:
        kind==='settlement'?`t.status IN ('succeeded','failed','cancelled') AND a.state='held' AND (NOT EXISTS(SELECT 1 FROM camery_durable.steps s WHERE s.tenant_id=t.tenant_id AND s.task_id=t.task_id AND s.kind='external') OR EXISTS(SELECT 1 FROM camery_integrations.operation_progress p WHERE p.tenant_id=j.tenant_id AND p.project_id=j.project_id AND p.operation_id=j.operation_id AND p.record->>'state' IN ('not_sent','rejected')))`:
        kind==='outbox'?`EXISTS(SELECT 1 FROM camery_integrations.outbox o WHERE o.tenant_id=j.tenant_id AND o.project_id=j.project_id AND o.generation_id=j.generation_id AND o.delivered_at IS NULL AND (o.lease_until IS NULL OR o.lease_until<=clock_timestamp()))`:
        `a.state='held' AND ((t.status IN ('queued','waiting') AND t.available_at<=clock_timestamp()) OR (t.status='running' AND t.lease_until<=clock_timestamp()))`;
      const rows=await pool.query<{generation_id:string;project_id:string;subject_id:string}>(`SELECT j.generation_id,j.project_id,j.subject_id FROM camery_integrations.generation_jobs j JOIN camery_durable.tasks t ON t.tenant_id=j.tenant_id AND t.task_id=j.planned_task_id JOIN camery_agents.budget_allocations a ON a.tenant_id=j.tenant_id AND a.project_id=j.project_id AND a.task_id=j.planned_task_id WHERE j.tenant_id=$1 AND j.project_id=ANY($2::text[]) AND t.workflow=$3 AND t.version=$4 AND j.record ? 'budget' AND ${condition} ORDER BY t.updated_at,j.generation_id LIMIT 1`,[config.tenantId,projectKeys,config.workflow.name,config.workflow.version]);return rows.rows[0]?generationCapture(Candidate,rows.rows[0],2048):null;
    }
    async function tick(){
      const phase=async(action:()=>Promise<void>)=>{if(closing)return;try{await action();}catch{console.error('Generation dispatch phase incomplete; original task and resources retained');}};
      await phase(async()=>{const message=await candidate('outbox');if(message&&!closing)await relay.relayOnce(scope(message));});
      await phase(async()=>{const terminal=await candidate('terminal');if(terminal&&!closing)await resources.releaseRecordedTerminal(scope(terminal),terminal.generation_id);});
      await phase(async()=>{const uncertain=await candidate('recovery');if(uncertain&&!closing)await recoverRecordedGenerationSubmission(services.execution,journal,scope(uncertain),uncertain.generation_id,config.worker.id);});
      await phase(async()=>{const late=await candidate('cancel_observation');if(late&&!closing)await services.cancellation?.resumeLateObservation(scope(late),late.generation_id,config.worker.id);});
      await phase(async()=>{const next=await candidate('execution');if(next&&!closing){const frame=await services.execution.load(scope(next),next.generation_id);await worker.runTask({tenantId:config.tenantId,taskId:frame.job.plannedTaskId},config.worker.id);}});
      await phase(async()=>{if(archivePending)return;const next=await candidate('archive');if(next&&!closing)archivePending=services.archiver.archive(scope(next),next.generation_id,AbortSignal.timeout(900000)).then(()=>{}).catch(()=>{console.error('Generation archive incomplete; original outputs and candidate identities retained');}).finally(()=>{archivePending=undefined;});});
      await phase(async()=>{const finished=await candidate('settlement');if(finished&&!closing)await resources.settleUnsent(scope(finished),finished.generation_id,config.worker.id);});
    }
    function schedule(){if(closing||!started||!config.worker.enabled)return;timer=setTimeout(()=>{timer=undefined;pending=tick().catch(()=>{console.error('Generation dispatch incomplete; original task and resources retained');}).finally(()=>{pending=undefined;schedule();});},config.worker.pollMs);}
    const stopAccepting=()=>{closing=true;started=false;if(timer)clearTimeout(timer);};
    const publication=new PostgresGenerationPublication(pool,services.media,services.selections,new LocalCastingMaterializationFiles(config.referenceFiles),base.versions);
    const adoptedFrameMedia=new AdoptedFrameMediaReader(new LocalCastingReferenceFiles(config.referenceFiles),new FfprobeCastingImageProbe(config.imageProbe));
    const cueAudioMedia=new CueAudioMediaReader(new LocalCastingReferenceFiles(config.referenceFiles,{mediaType:'audio'}));
    const takeVideoMedia=new TakeVideoMediaReader(new LocalCastingReferenceFiles(config.referenceFiles,{mediaType:'video'}));
    const adoptedFrameReuse=new AdoptedFrameReuse(adoptedFrameMedia,base.versions);
    const frameAssetSwitch=new FrameAssetSwitch(adoptedFrameMedia,base.versions);
    return Object.freeze({projectOptions:Object.freeze({...base,...services.projectOptions,generationAdmission:resources,generationPublication:publication,adoptedFrameMedia,cueAudioMedia,takeVideoMedia,adoptedFrameReuse,frameAssetSwitch}),services,resources,start(){if(closing)throw new GenerationError('CONFLICT','generation runtime closing');if(!started){started=true;schedule();}},stopAccepting,settleBilled(scope:Parameters<PostgresGenerationResources['settleBilled']>[0],id:string,command:Parameters<PostgresGenerationResources['settleBilled']>[2]){return resources.settleBilled(scope,id,command,services.execution);},close(){if(!closed){stopAccepting();closed=(async()=>{await pending;await archivePending;await pool.end();})();}return closed;}});
  }catch(problem){void pool.end().catch(()=>{});throw problem;}
}
