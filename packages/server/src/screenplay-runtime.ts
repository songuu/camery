import {z} from 'zod';
import {Id} from '@camery/script/contracts';
import {ScreenplayError} from '@camery/script/screenplay/contracts';
import {screenplayExecution} from '@camery/script/screenplay/node';
import type {ScreenplayWorkflowOptions} from '@camery/script/screenplay/node';
import {ModelSession,canonical} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {NodeHttpTransport,OpenAiCompatibleLlm} from '@camery/model-modes';
import type {ScreenplayDeploymentConfig} from './screenplay-config.js';

export interface ScreenplayModelPreset{readonly execution:ReturnType<typeof screenplayExecution>;readonly label:string}
export interface ScreenplayModelRuntime{readonly presetFor:(projectId:string)=>ScreenplayModelPreset|null;readonly sessionFor:ScreenplayWorkflowOptions['sessionFor']}
const Scope=z.strictObject({tenantId:Id,projectId:Id});
const Binding=Scope.extend({execution:z.unknown()});
const Task=z.strictObject({tenantId:Id,taskId:Id});
/** Deployment-only profiles are captured once; construction never invokes the provider. */
export function createScreenplayModelRuntime(config:ScreenplayDeploymentConfig):ScreenplayModelRuntime{
  try{
    const supplied=snapshotJson(config,65536),{tenantId,projectId}=Scope.parse({tenantId:supplied.tenantId,projectId:supplied.projectId}),text=supplied.text;
    if(!text)return Object.freeze({presetFor:()=>null,sessionFor:async()=>{throw new ScreenplayError('INCOMPLETE','text model unavailable','configuration');}});
    const execution=screenplayExecution({connectionId:text.connectionId,modelIdentity:text.modelIdentity,modeDigest:text.modeDigest,evidence:'live_model',modelTier:'balanced',currency:text.currency,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{}),limits:text.limits});
    const profile=canonical(execution),preset=Object.freeze({execution,label:text.label});
    const transport=new NodeHttpTransport({tenantId,connectionId:text.connectionId,baseUrl:text.baseUrl,timeoutMs:text.timeoutMs,maxInFlight:1,
      // Keep the original 2 MiB canonical input bound; wire framing is a separate bounded allowance.
      maxRequestBytes:2097152+65536,allowPrivateNetworks:text.allowPrivateNetworks,allowInsecureHttp:text.allowInsecureHttp,
      auth:{scheme:'Bearer',credentialRef:'screenplay-text',resolveSecret:async()=>text.token}});
    const client=new OpenAiCompatibleLlm(transport,{model:text.modelIdentity,structuredOutput:text.structuredOutput});
    return Object.freeze({presetFor:(requested:string)=>requested===projectId?preset:null,
      sessionFor:async(binding:Parameters<ScreenplayWorkflowOptions['sessionFor']>[0],task:Parameters<ScreenplayWorkflowOptions['sessionFor']>[1])=>{
        try{
          const request=Binding.parse(snapshotJson(binding,8192)),identity=Task.parse(snapshotJson(task,2048));
          // Exact canonical equality pins prices, reservations and limits as well as provider identity.
          if(request.tenantId!==tenantId||request.projectId!==projectId||identity.tenantId!==tenantId||canonical(request.execution)!==profile)throw new Error('Profile mismatch');
          return new ModelSession(client,{tenantId,connectionId:text.connectionId,modeDigest:text.modeDigest,modelIdentity:text.modelIdentity,evidence:'live_model',maxCalls:1,timeoutMs:text.timeoutMs,maxInputBytes:2097152,maxOutputBytes:524288});
        }catch{throw new ScreenplayError('CONFLICT','text execution binding','configuration');}
      }});
  }catch{throw new ScreenplayError('INVALID_INPUT','text runtime','configuration');}
}
