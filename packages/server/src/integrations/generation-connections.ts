import {createHash} from 'node:crypto';
import {z} from 'zod';
import {NodeHttpTransport,ModelError,ModeDefinition,type ModelModeRegistry,type HttpTransport,type HttpRequest,type CallContext} from '@camery/model-modes';
import {StableId} from '@camery/ir';
import {ModePinSchema} from '@camery/ir/model-mode';
import {GenerationScopeSchema,GenerationConnectionPinSchema,GENERATION_COMMAND_BYTES} from '@camery/ir/integration-generation';
import {WorkbenchDraftKeySchema,WorkbenchDraftRevisionSchema} from '@camery/ir/workbench-author-types';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture,generationDigest,GenerationError} from './generation-data.js';
import {ComfyFrameWorkflow,ComfyGenerationBindingsSchema,type ComfyGenerationProfile} from './comfy-generation-adapter.js';
import type {GenerationScope} from './generation-store.js';
import {queueGenerationTransport} from './generation-http-queue.js';

const unique=<T>(values:T[])=>new Set(values).size===values.length;
const Http=z.strictObject({timeoutMs:z.int().min(1000).max(300000),maxInFlight:z.int().min(1).max(64),maxRequestBytes:z.int().min(1024).max(16777216),maxResponseBytes:z.int().min(1024).max(67108864),maxUploadBytes:z.int().min(1).max(67108864),allowPrivateNetworks:z.boolean(),allowInsecureHttp:z.boolean()});
const Connection=z.strictObject({connectionId:StableId,instanceId:WorkbenchDraftKeySchema,configurationVersion:WorkbenchDraftRevisionSchema,baseUrl:z.string().min(1).max(2048),projectKeys:z.array(WorkbenchDraftKeySchema).min(1).max(256).refine(unique),maximumConcurrentJobs:z.int().min(1).max(64).default(1),maximumOutputImages:z.int().min(1).max(8).optional(),connectorProfile:z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$(?![\s\S])/),mode:ModePinSchema,workflowDigest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),environment:z.record(z.string().min(1).max(128),z.string().min(1).max(1024)),mappings:z.array(z.strictObject({parameter:z.string().min(1).max(200),nodeId:z.string().min(1).max(200),inputPath:z.array(z.string().min(1).max(200)).min(1).max(16)})).min(1).max(64),bindings:ComfyGenerationBindingsSchema,http:Http});
export const GenerationConnectionsSchema=z.strictObject({schema:z.literal('camery.generation-connections/v1'),tenantId:WorkbenchDraftKeySchema,connections:z.array(Connection).min(1).max(32).refine(rows=>unique(rows.map(row=>row.connectionId)))});
const File=z.strictObject({connectionId:StableId});
function endpoint(input:string){try{if(input.trim()!==input||/[\s\\]/u.test(input))throw new Error();const url=new URL(input);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error();url.pathname=url.pathname.replace(/\/?$/,'/');return url.href;}catch{throw new GenerationError('INVALID_INPUT','installed Comfy endpoint declaration');}}
type Pin=z.infer<typeof GenerationConnectionPinSchema>;

/** Installed declarations only. Construction reads no files, DNS, provider environment or secrets and makes no HTTP requests. */
export function createGenerationConnections(input:{configuration:unknown;workflows:readonly {connectionId:string;bytes:Uint8Array}[];modes:Pick<ModelModeRegistry,'resolve'>}){
  const config=generationCapture(GenerationConnectionsSchema,input.configuration,8388608),files=new Map<string,Uint8Array>();
  if(!Array.isArray(input.workflows)||input.workflows.length!==config.connections.length)throw new GenerationError('INVALID_INPUT','complete installed workflow files');
  for(const item of input.workflows){const key=generationCapture(File,{connectionId:item.connectionId},128).connectionId;if(files.has(key)||!(item.bytes instanceof Uint8Array)||item.bytes.byteLength===0||item.bytes.byteLength>4194304)throw new GenerationError('INPUT_LIMIT','unique complete workflow file');files.set(key,new Uint8Array(item.bytes));}
  const entries=new Map<string,{pin:Pin;mode:z.infer<typeof ModeDefinition>;installed:z.infer<typeof Connection>;bytes:Uint8Array;transport:HttpTransport;archiveTransport:HttpTransport;compiler:ComfyFrameWorkflow}>(),instances=new Set<string>(),endpoints=new Set<string>();
  for(const original of config.connections){
    const installed={...original,baseUrl:endpoint(original.baseUrl)},bytes=files.get(installed.connectionId);if(!bytes||createHash('sha256').update(bytes).digest('hex')!==installed.workflowDigest)throw new GenerationError('CONFLICT','installed workflow raw SHA');
    if(instances.has(installed.instanceId)||endpoints.has(installed.baseUrl))throw new GenerationError('CONFLICT','one connection namespace per physical Comfy instance');instances.add(installed.instanceId);endpoints.add(installed.baseUrl);
    const mode=generationCapture(ModeDefinition,input.modes.resolve(installed.mode),1048576);if(generationDigest(mode,1048576)!==installed.mode.digest||mode.kind!=='image'||mode.connector.kind!=='comfyui'||mode.connector.profile!==installed.connectorProfile||!mode.compiler.keyframe)throw new GenerationError('CONFLICT','exact installed Comfy keyframe mode');
    const pin=generationCapture(GenerationConnectionPinSchema,{connectionId:installed.connectionId,configurationVersion:installed.configurationVersion,identityDigest:generationDigest({kind:'comfyui',tenantId:config.tenantId,instanceId:installed.instanceId,baseUrl:installed.baseUrl},8192),workflowDigest:installed.workflowDigest,environmentDigest:generationDigest({environment:installed.environment,connectorProfile:installed.connectorProfile,mappings:installed.mappings,bindings:installed.bindings,http:installed.http,projectKeys:installed.projectKeys,maximumConcurrentJobs:installed.maximumConcurrentJobs,...(installed.maximumOutputImages!==undefined?{maximumOutputImages:installed.maximumOutputImages}:{})},1048576),mode:installed.mode},GENERATION_COMMAND_BYTES);
    let node:NodeHttpTransport;try{node=new NodeHttpTransport({tenantId:config.tenantId,connectionId:installed.connectionId,baseUrl:installed.baseUrl,...installed.http});}catch{throw new GenerationError('INVALID_INPUT','installed Comfy HTTP policy');}
    const exchange=queueGenerationTransport(node,installed.http),view=(low:boolean):HttpTransport=>Object.freeze({exchange(request:HttpRequest,context:CallContext){if(context.tenantId!==config.tenantId||context.connectionId!==pin.connectionId||context.modeDigest!==pin.mode.digest)throw new ModelError('CONNECTION_SCOPE','original generation connection','not_sent');if(low&&(request.method!=='GET'||request.effect!=='read'))throw new ModelError('INVALID_INPUT','read-only generation archive transport','not_sent');return exchange(request,context,low);}}),transport=view(false),archiveTransport=view(true);
    const profile:ComfyGenerationProfile={binding:pin,workflowBytes:bytes,mappings:installed.mappings,bindings:installed.bindings};entries.set(pin.connectionId,{pin,mode,installed,bytes,transport,archiveTransport,compiler:new ComfyFrameWorkflow(profile)});
  }
  function selected(scopeInput:GenerationScope,pinInput:Pin){const scope=generationCapture(GenerationScopeSchema,scopeInput,4096),pin=generationCapture(GenerationConnectionPinSchema,pinInput,GENERATION_COMMAND_BYTES),entry=entries.get(pin.connectionId);if(scope.tenantId!==config.tenantId||!entry||!entry.installed.projectKeys.includes(scope.projectId)||!jsonEqual(entry.pin,pin))throw new GenerationError('CONFLICT','original project-bound connection configuration is not installed');return entry;}
  return Object.freeze({
    list(scopeInput:GenerationScope){const scope=generationCapture(GenerationScopeSchema,scopeInput,4096);if(scope.tenantId!==config.tenantId)throw new GenerationError('CONFLICT','generation connection tenant');return [...entries.values()].filter(entry=>entry.installed.projectKeys.includes(scope.projectId)).map(entry=>entry.pin);},
    resolve(scope:GenerationScope,pin:Pin){const entry=selected(scope,pin);return {profile:{binding:entry.pin,workflowBytes:new Uint8Array(entry.bytes),mappings:structuredClone(entry.installed.mappings),bindings:structuredClone(entry.installed.bindings)} satisfies ComfyGenerationProfile,transport:entry.transport};},
    archiveTransport(scope:GenerationScope,pin:Pin){return selected(scope,pin).archiveTransport;},
    compiler(scope:GenerationScope,pin:Pin){return selected(scope,pin).compiler;},
    outputLimit(scope:GenerationScope,pin:Pin){return selected(scope,pin).installed.maximumOutputImages??1;},
    policy(scope:GenerationScope,pin:Pin){const entry=selected(scope,pin),capacity=entry.mode.capabilities.maxConcurrency;if(capacity.value===null||capacity.verification==='unverified'||capacity.value<1)throw new GenerationError('CONFLICT','declared Comfy concurrency required');return {mode:entry.mode,physicalDigest:generationDigest({contractVersion:1,kind:'comfyui',tenantId:config.tenantId,instanceId:entry.installed.instanceId},8192),maximumConcurrentJobs:Math.min(64,entry.installed.maximumConcurrentJobs,capacity.value),maximumOutputImages:entry.installed.maximumOutputImages??1};}
  });
}
export type GenerationConnections=ReturnType<typeof createGenerationConnections>;
