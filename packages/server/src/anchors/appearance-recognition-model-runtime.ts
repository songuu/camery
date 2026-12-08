import {z} from 'zod';
import {ModelSession} from '@camery/methods';
import {NodeHttpTransport,OpenAiCompatibleLlm} from '@camery/model-modes';
import {EpisodeExecutionSchema,executionForEpisodes} from '@camery/script/node';
import {AppearanceRecognitionTaskReferenceSchema,type AppearanceRecognitionTaskReference} from '@camery/ir/appearance-recognition-run';
import {BibleTextConfigSchema,bibleTextModeDigest,type BibleTextConfig} from '../bible-config.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {appearanceRecognitionDigest as hash,appearanceRecognitionTaskId} from './appearance-recognition-record.js';
import type {AppearanceRecognitionWorkflowOptions} from './appearance-recognition-workflow.js';
import {RECOGNITION_WORKER_CONFIG_BYTES} from './appearance-recognition-worker-config.js';

const ref=AppearanceRecognitionTaskReferenceSchema.shape;
const Config=z.strictObject({tenantId:ref.tenantId,originals:z.array(AppearanceRecognitionTaskReferenceSchema).max(128),models:z.array(BibleTextConfigSchema).max(32)});
const Binding=z.strictObject({tenantId:ref.tenantId,projectKey:ref.projectKey,execution:EpisodeExecutionSchema}),Task=z.strictObject({tenantId:ref.tenantId,taskId:ref.projectKey});

/** Construction installs explicit transports only; a fresh one-call session is created after the original execution gate. */
export function createAppearanceRecognitionModelRuntime(input:{tenantId:string;originals:readonly AppearanceRecognitionTaskReference[];models:readonly BibleTextConfig[]}):{sessionFor:AppearanceRecognitionWorkflowOptions['sessionFor']}{
  const config=captureProjectCommand(Config,input,'recognition model host',RECOGNITION_WORKER_CONFIG_BYTES+16_384),tasks=new Map<string,string>(),models=new Map<string,{text:z.infer<typeof BibleTextConfigSchema>;client:OpenAiCompatibleLlm}>();
  for(const original of config.originals){const id=appearanceRecognitionTaskId(original);if(original.tenantId!==config.tenantId||tasks.has(id))throw new ProjectApplicationError('INVALID_INPUT','recognition model original manifest');tasks.set(id,original.projectKey);}
  for(const text of config.models){
    if(text.modeDigest!==bibleTextModeDigest(text))throw new ProjectApplicationError('INVALID_INPUT','recognition physical model digest');
    const execution=executionForEpisodes({connectionId:text.connectionId,modelIdentity:text.modelIdentity,modeDigest:text.modeDigest,evidence:'live_model',modelTier:'balanced',currency:text.currency,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{}),limits:text.limits}),pin=hash(execution);
    if(models.has(pin))throw new ProjectApplicationError('INVALID_INPUT','recognition duplicate installed execution');
    const transport=new NodeHttpTransport({tenantId:config.tenantId,connectionId:text.connectionId,baseUrl:text.baseUrl,timeoutMs:text.timeoutMs,maxInFlight:1,maxRequestBytes:2_097_152+65_536,allowPrivateNetworks:text.allowPrivateNetworks,allowInsecureHttp:text.allowInsecureHttp,auth:{scheme:'Bearer',credentialRef:'appearance-recognition-text',resolveSecret:async()=>text.token}});
    models.set(pin,{text,client:new OpenAiCompatibleLlm(transport,{model:text.modelIdentity,structuredOutput:text.structuredOutput})});
  }
  return Object.freeze({sessionFor:async(binding,task)=>{
    const request=captureProjectCommand(Binding,binding,'recognition original model binding',16_384),identity=captureProjectCommand(Task,task,'recognition model task',2048),installed=models.get(hash(request.execution));
    if(request.tenantId!==config.tenantId||identity.tenantId!==config.tenantId||tasks.get(identity.taskId)!==request.projectKey||!installed)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','recognition exact installed execution unavailable');
    const text=installed.text;return new ModelSession(installed.client,{tenantId:config.tenantId,connectionId:text.connectionId,modeDigest:text.modeDigest,modelIdentity:text.modelIdentity,evidence:'live_model',maxCalls:1,timeoutMs:text.timeoutMs,maxInputBytes:2_097_152,maxOutputBytes:524_288});
  }});
}
