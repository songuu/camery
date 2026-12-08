import {ModelSession,freeze} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {NodeHttpTransport,OpenAiCompatibleLlm} from '@camery/model-modes';
import {TrendsError} from './contracts.js';
import {trendDigest} from './data.js';
import {captureTrendReviewHostManifest} from './review-host.js';
import type {TrendReviewRuntimeOptions} from './review-runtime.js';
import type {TrendReviewWorkerDeployment} from './review-worker-config.js';

/** One live bounded session per original attempt. Actual decisions still use the original external journal keys. */
export function createTrendReviewModel(config:Pick<TrendReviewWorkerDeployment,'manifest'|'text'>):TrendReviewRuntimeOptions['modelFor']{
  const manifest=captureTrendReviewHostManifest(config.manifest),text=freeze(snapshotJson(config.text,65536)),plans=new Map(manifest.entries.map(row=>[row.taskId,trendDigest(row.plan)]));
  const transport=new NodeHttpTransport({tenantId:manifest.tenantId,connectionId:text.connectionId,baseUrl:text.baseUrl,timeoutMs:text.timeoutMs,maxInFlight:1,maxRequestBytes:262144,
    allowPrivateNetworks:text.allowPrivateNetworks,allowInsecureHttp:text.allowInsecureHttp,auth:{scheme:'Bearer',credentialRef:'trend-review-text',resolveSecret:async()=>text.token}});
  const client=new OpenAiCompatibleLlm(transport,{model:text.modelIdentity,structuredOutput:text.structuredOutput});
  return async(task,plan)=>{
    if(task.tenantId!==manifest.tenantId||plan.projectId!==manifest.projectId||plan.subjectId!==manifest.subjectId||plans.get(task.taskId)!==trendDigest(plan)||plan.taskBudget.currency!==text.currency)throw new TrendsError('CONFIG_CONFLICT','trend review original model task binding');
    const session=new ModelSession(client,{tenantId:manifest.tenantId,connectionId:text.connectionId,modeDigest:text.modeDigest,modelIdentity:text.modelIdentity,evidence:'live_model',maxCalls:4,timeoutMs:text.timeoutMs,maxInputBytes:196608,maxOutputBytes:32768});
    return Object.freeze({session,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{})});
  };
}
