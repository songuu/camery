import {z} from 'zod';
import {Id} from '@camery/script/contracts';
import {QualityError,QUALITY_REVIEW_INPUT_BYTES,QUALITY_REVIEW_OUTPUT_BYTES} from '@camery/script/quality';
import {qualityExecution} from '@camery/script/quality/node';
import type {QualityWorkflowOptions} from '@camery/script/quality/node';
import {ModelSession,canonical} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {NodeHttpTransport,OpenAiCompatibleLlm} from '@camery/model-modes';
import type {QualityDeploymentConfig} from './quality-config.js';

const Scope=z.strictObject({tenantId:Id,projectId:Id}),Binding=Scope.extend({execution:z.unknown()}),Task=z.strictObject({tenantId:Id,taskId:Id});
export interface QualityModelRuntime {readonly executions:Readonly<Record<'story'|'continuity'|'production',ReturnType<typeof qualityExecution>|null>>;readonly sessionFor:QualityWorkflowOptions['sessionFor']}

/** A separate reviewer deployment. Original run validation enforces independence from producing models. */
export function createQualityModelRuntime(config:QualityDeploymentConfig):QualityModelRuntime {
  try{
    const supplied=snapshotJson(config,65536),{tenantId,projectId}=Scope.parse({tenantId:supplied.tenantId,projectId:supplied.projectId});
    const executions:Record<'story'|'continuity'|'production',ReturnType<typeof qualityExecution>|null>={story:null,continuity:null,production:null};
    const profiles=new Map<string,{privateProfile:string;create:()=>ModelSession}>();
    for(const phase of ['story','continuity','production'] as const){
      const text=supplied.texts[phase];if(!text)continue;
      const execution=qualityExecution({connectionId:text.connectionId,modelIdentity:text.modelIdentity,modeDigest:text.modeDigest,evidence:'live_model',modelTier:'balanced',currency:text.currency,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{}),limits:text.limits},0),profile=canonical(execution),privateProfile=canonical({baseUrl:text.baseUrl,token:text.token,structuredOutput:text.structuredOutput,timeoutMs:text.timeoutMs,allowPrivateNetworks:text.allowPrivateNetworks,allowInsecureHttp:text.allowInsecureHttp});executions[phase]=execution;
      const previous=profiles.get(profile);if(previous){if(previous.privateProfile!==privateProfile)throw new Error();continue;}
      const transport=new NodeHttpTransport({tenantId,connectionId:text.connectionId,baseUrl:text.baseUrl,timeoutMs:text.timeoutMs,maxInFlight:1,maxRequestBytes:QUALITY_REVIEW_INPUT_BYTES+65536,allowPrivateNetworks:text.allowPrivateNetworks,allowInsecureHttp:text.allowInsecureHttp,auth:{scheme:'Bearer',credentialRef:'quality-text',resolveSecret:async()=>text.token}});
      const client=new OpenAiCompatibleLlm(transport,{model:text.modelIdentity,structuredOutput:text.structuredOutput});
      profiles.set(profile,{privateProfile,create:()=>new ModelSession(client,{tenantId,connectionId:text.connectionId,modeDigest:text.modeDigest,modelIdentity:text.modelIdentity,evidence:'live_model',maxCalls:1,timeoutMs:text.timeoutMs,maxInputBytes:QUALITY_REVIEW_INPUT_BYTES,maxOutputBytes:QUALITY_REVIEW_OUTPUT_BYTES})});
    }
    return Object.freeze({executions:Object.freeze(executions),sessionFor:async(binding:Parameters<QualityWorkflowOptions['sessionFor']>[0],task:Parameters<QualityWorkflowOptions['sessionFor']>[1])=>{
      try{
        const request=Binding.parse(snapshotJson(binding,8192)),identity=Task.parse(snapshotJson(task,2048));
        if(request.tenantId!==tenantId||request.projectId!==projectId||identity.tenantId!==tenantId)throw new Error();
        const selected=profiles.get(canonical(request.execution));if(!selected)throw new QualityError('INCOMPLETE','quality profile unavailable','configuration');return selected.create();
      }catch{throw new QualityError('CONFLICT','quality execution binding','configuration');}
    }});
  }catch{throw new QualityError('INVALID_INPUT','quality model runtime','configuration');}
}
