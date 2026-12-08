import {z} from 'zod';
import {ComplianceError,Id,MODEL_INPUT_BYTES,MODEL_OUTPUT_BYTES} from '@camery/compliance';
import {scanExecution} from '@camery/compliance/node';
import type {PrecheckWorkflowOptions} from '@camery/compliance/node';
import {ModelSession,canonical} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {NodeHttpTransport,OpenAiCompatibleLlm} from '@camery/model-modes';
import type {ComplianceDeploymentConfig} from './compliance-config.js';

const Scope=z.strictObject({tenantId:Id,projectId:Id}),Binding=Scope.extend({execution:z.unknown()}),Task=z.strictObject({tenantId:Id,taskId:Id});
export interface ComplianceModelRuntime {readonly execution:ReturnType<typeof scanExecution>|null;readonly sessionFor:PrecheckWorkflowOptions['sessionFor']}

/** Exact stored execution binding; construction never calls the classifier or supplies a new policy. */
export function createComplianceModelRuntime(config:ComplianceDeploymentConfig):ComplianceModelRuntime {
  try{
    const supplied=snapshotJson(config,65536),{tenantId,projectId}=Scope.parse({tenantId:supplied.tenantId,projectId:supplied.projectId}),text=supplied.text;
    if(!text)return Object.freeze({execution:null,sessionFor:async()=>{throw new ComplianceError('INCOMPLETE','classification model unavailable','configuration');}});
    const execution=scanExecution({connectionId:text.connectionId,modelIdentity:text.modelIdentity,modeDigest:text.modeDigest,evidence:'live_model',modelTier:'balanced',currency:text.currency,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{}),limits:text.limits},1),profile=canonical(execution);
    const transport=new NodeHttpTransport({tenantId,connectionId:text.connectionId,baseUrl:text.baseUrl,timeoutMs:text.timeoutMs,maxInFlight:1,maxRequestBytes:MODEL_INPUT_BYTES+65536,allowPrivateNetworks:text.allowPrivateNetworks,allowInsecureHttp:text.allowInsecureHttp,auth:{scheme:'Bearer',credentialRef:'compliance-text',resolveSecret:async()=>text.token}});
    const client=new OpenAiCompatibleLlm(transport,{model:text.modelIdentity,structuredOutput:text.structuredOutput});
    return Object.freeze({execution,sessionFor:async(binding:Parameters<PrecheckWorkflowOptions['sessionFor']>[0],task:Parameters<PrecheckWorkflowOptions['sessionFor']>[1])=>{
      try{const request=Binding.parse(snapshotJson(binding,8192)),identity=Task.parse(snapshotJson(task,2048));if(request.tenantId!==tenantId||request.projectId!==projectId||identity.tenantId!==tenantId||canonical(request.execution)!==profile)throw new Error();return new ModelSession(client,{tenantId,connectionId:text.connectionId,modeDigest:text.modeDigest,modelIdentity:text.modelIdentity,evidence:'live_model',maxCalls:1,timeoutMs:text.timeoutMs,maxInputBytes:MODEL_INPUT_BYTES,maxOutputBytes:MODEL_OUTPUT_BYTES});}
      catch{throw new ComplianceError('CONFLICT','classification execution binding','configuration');}
    }});
  }catch{throw new ComplianceError('INVALID_INPUT','classification runtime','configuration');}
}
