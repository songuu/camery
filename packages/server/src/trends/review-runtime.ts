import {z} from 'zod';
import {AgentError,createModelDecisionDriver,type ModelDriverOptions} from '@camery/agents';
import type {ModelSession} from '@camery/methods';
import type {TrendReviewPreset} from '@camery/ir/trend-review-start';
import {DurableWorker,type DurableStore,type TaskKey} from '@camery/durable';
import {createTrendReviewWorkflow,type TrendReviewWorkflowOptions,type TrendReviewWorkflowPlan} from './review-workflow.js';
import {captureTrendReviewHostManifest,createTrendReviewHost,type TrendReviewHostOptions} from './review-host.js';
import {TrendsError} from './contracts.js';
import {trendReviewPresetDigest} from './review-start-data.js';

export interface TrendReviewModelPreset{
  readonly session:ModelSession;readonly reservation:ModelDriverOptions['reservation'];readonly pricing?:ModelDriverOptions['pricing'];
}
export interface TrendReviewRuntimeOptions extends Pick<TrendReviewWorkflowOptions,'ledger'|'native'|'candidate'|'archive'|'resolveSubject'|'questions'|'now'>,Pick<TrendReviewHostOptions,'manifest'|'workerId'|'pollMs'|'tasksPerRound'|'onObservation'>{
  readonly durable:DurableStore;readonly runTimeoutMs?:number;
  modelFor(task:Readonly<TaskKey>,plan:Readonly<TrendReviewWorkflowPlan>):Promise<TrendReviewModelPreset>;
}
/** Composes existing real sessions, source applications and budget ports; no anonymous identity or synthetic model fallback. */
export function createTrendReviewRuntime(options:TrendReviewRuntimeOptions){
  const manifest=captureTrendReviewHostManifest(options.manifest),runTimeoutMs=z.int().min(1000).max(600000).parse(options.runTimeoutMs??300000);
  const modelFor=options.modelFor.bind(options),resolveSubject=options.resolveSubject.bind(options),entries=new Map(manifest.entries.map(row=>[row.taskId,row])),plans=new Map(manifest.entries.map(row=>[row.taskId,row.plan]));
  const worker=new DurableWorker(options.durable,{leaseMs:15000,runTimeoutMs,maxSteps:32});
  for(const role of new Set(manifest.entries.map(row=>row.command.role))){
    worker.register(createTrendReviewWorkflow({tenantId:manifest.tenantId,role,ledger:options.ledger,journal:options.durable,native:options.native,candidate:options.candidate,archive:options.archive,resolveSubject,
      ...(options.questions?{questions:options.questions}:{}),...(options.now?{now:options.now}:{}),
      async planFor(task){const plan=plans.get(task.taskId);if(task.tenantId!==manifest.tenantId||!plan)throw new TrendsError('NOT_FOUND','configured trend review task plan');return plan;},
      async preparationFor(task){if(task.tenantId!==manifest.tenantId)throw new TrendsError('NOT_FOUND','configured trend review preparation');return entries.get(task.taskId)?.launch?.preparation??null;},
      async driverFor(task,plan,registered){
        const preset=await modelFor(task,plan);if(preset.session.profile.evidence!=='live_model')throw new AgentError('MODEL_BINDING');
        const driver=createModelDecisionDriver(registered.agents,registered.tools,registered.agent,preset.session,{modelTier:'balanced',currency:plan.taskBudget.currency,reservation:preset.reservation,...(preset.pricing?{pricing:preset.pricing}:{})});
        const launch=entries.get(task.taskId)?.launch;
        if(launch){
          const model=driver.model;if(driver.evidence!=='live_model'||!model||model.modelTier!=='balanced')throw new AgentError('MODEL_BINDING');
          const actual:TrendReviewPreset['model']={connectionId:model.connectionId,modelIdentity:model.modelIdentity,modeDigest:model.modeDigest,evidence:driver.evidence,modelTier:model.modelTier,currency:driver.currency,reservation:driver.reservation,...(model.pricing?{pricing:model.pricing}:{})};
          if(trendReviewPresetDigest({role,taskBudget:plan.taskBudget,allocationBudget:plan.allocationBudget,model:actual})!==launch.command.expectedPresetDigest)throw new TrendsError('CONFIG_CONFLICT','trend review original public preset');
        }
        return driver;
      }}));
  }
  // Ports remain caller-owned. Await run() before the outer deployment closes its existing pools/session resources.
  return createTrendReviewHost({manifest,workerId:options.workerId,durable:options.durable,archive:options.archive,worker,
    ...(options.pollMs===undefined?{}:{pollMs:options.pollMs}),...(options.tasksPerRound===undefined?{}:{tasksPerRound:options.tasksPerRound}),...(options.onObservation?{onObservation:options.onObservation}:{})});
}
