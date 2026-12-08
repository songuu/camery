import {z} from 'zod';
import {NodeHttpTransport,type HttpTransport,type CallContext,type HttpRequest,ModelError} from '@camery/model-modes';
import {AnchorCastingPreparationSchema} from '@camery/ir/anchor-casting';
import {AnchorCastingTaskReferenceSchema,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {createAnchorCastingCatalog} from './casting-catalog.js';
import {ANCHOR_CASTING_PROFILE_BYTES} from './casting-contracts.js';
import {captureCastingRecord,type CastingRecord} from './casting-record.js';
import {CastingConnectionBindingSchema} from './casting-execution.js';

const Id=AnchorCastingPreparationSchema.shape.tenantId,Slug=AnchorCastingPreparationSchema.shape.profile.shape.id;
const unique=<T>(values:T[])=>new Set(values).size===values.length;
const Http=z.strictObject({timeoutMs:z.int().min(1000).max(300_000),maxInFlight:z.int().min(1).max(64),maxRequestBytes:z.int().min(1024).max(16_777_216),maxResponseBytes:z.int().min(1024).max(67_108_864),maxUploadBytes:z.int().min(1).max(67_108_864).optional(),allowPrivateNetworks:z.boolean(),allowInsecureHttp:z.boolean()});
const Connection=z.strictObject({connectionId:Id,instanceId:Id,baseUrl:z.string().min(1).max(2048),projectKeys:z.array(Id).min(1).max(256).refine(unique),connectorProfiles:z.array(Slug).min(1).max(64).refine(unique),maximumConcurrentJobs:z.int().min(1).max(64),http:Http});
/** Trusted worker installation only. Authentication is not configured by this version. */
export const AnchorCastingConnectionsSchema=z.strictObject({schema:z.literal('camery.anchor-casting-connections/v1'),tenantId:Id,connections:z.array(Connection).min(1).max(64).refine(values=>unique(values.map(value=>value.connectionId)))});
export const ANCHOR_CASTING_CONNECTIONS_BYTES=1_048_576;
export type AnchorCastingConnections=z.infer<typeof AnchorCastingConnectionsSchema>;
const hash=(input:unknown,bytes=1_048_576)=>projectCommandDigest(input,bytes,'casting installed connection identity');
function fail(detail:string):never{throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting connection '+detail);}
function endpoint(input:string):string{
  try{
    // WHY: canonical endpoint identity must not depend on URL spelling or an omitted trailing slash.
    if(input.trim()!==input||/[\s\\]/u.test(input))throw new Error();
    const url=new URL(input);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error();
    url.pathname=url.pathname.replace(/\/?$/,'/');return url.href;
  }catch{fail('endpoint declaration');}
}

/** Constructing the resolver captures config and transport methods, but performs no DNS, secret or HTTP operation. */
export function createAnchorCastingConnections(input:{deployment:unknown;connections:unknown}){
  const config=captureProjectCommand(AnchorCastingConnectionsSchema,input.connections,'anchor casting worker connections',ANCHOR_CASTING_CONNECTIONS_BYTES),catalog=createAnchorCastingCatalog(input.deployment);
  if(config.tenantId!==catalog.tenantId)fail('deployment tenant');
  const byConnection=new Map<string,{installed:z.infer<typeof Connection>;physicalDigest:string;configurationDigest:string;transport:HttpTransport}>(),instances=new Set<string>(),endpoints=new Set<string>();
  for(const original of config.connections){
    const baseUrl=endpoint(original.baseUrl),installed={...original,baseUrl};
    if(instances.has(installed.instanceId)||endpoints.has(baseUrl))fail('one logical namespace per physical instance and endpoint');
    instances.add(installed.instanceId);endpoints.add(baseUrl);
    // Stable capacity namespace excludes policy/mode limits. Full endpoint/policy identity is bound separately for replay.
    const physicalDigest=hash({contractVersion:1,kind:'comfyui',tenantId:config.tenantId,instanceId:installed.instanceId});
    const configurationDigest=hash({contractVersion:1,kind:'comfyui',tenantId:config.tenantId,connection:installed});
    let node:NodeHttpTransport;
    try{node=new NodeHttpTransport({tenantId:config.tenantId,connectionId:installed.connectionId,baseUrl,...installed.http});}
    catch{fail('HTTP policy declaration');}
    const exchange=node.exchange.bind(node),transport:HttpTransport=Object.freeze({exchange});
    byConnection.set(installed.connectionId,{installed,physicalDigest,configurationDigest,transport});
  }
  return Object.freeze({
    async resolve(referenceInput:AnchorCastingTaskReference,recordInput:CastingRecord,signal:AbortSignal){
      signal.throwIfAborted();
      const reference=captureProjectCommand(AnchorCastingTaskReferenceSchema,referenceInput,'casting original connection reference',8192);
      if(reference.tenantId!==config.tenantId)fail('tenant binding');
      const record=captureCastingRecord(recordInput,{tenantId:reference.tenantId,projectKey:reference.projectKey,preparationId:reference.preparationId,subjectId:reference.subjectId,authorId:reference.authorId,target:{tenantId:reference.nativeTenantId,projectId:reference.nativeProjectId}}),p=record.preparation;
      if(record.recordDigest!==reference.recordDigest||p.digest!==reference.preparationDigest)fail('original preparation digests');
      const selected=byConnection.get(p.profile.connectionId);
      if(!selected||!selected.installed.projectKeys.includes(reference.projectKey)||!selected.installed.connectorProfiles.includes(record.execution.profile.connectorProfile))fail('project and connector binding');
      const profile=catalog.profiles.resolve({tenantId:reference.tenantId,projectKey:reference.projectKey,subjectId:reference.subjectId,profileId:p.profile.id});
      if(hash(profile,ANCHOR_CASTING_PROFILE_BYTES)!==record.execution.profileDigest)fail('exact original installed profile required');
      const mode=catalog.modes.resolve(p.profile.mode),capacity=mode.capabilities.maxConcurrency;
      if(mode.kind!=='image'||mode.connector.kind!=='comfyui'||mode.connector.profile!==profile.connectorProfile||capacity.value===null||capacity.verification==='unverified')fail('image mode and declared concurrency');
      const body={contractVersion:1 as const,tenantId:reference.tenantId,projectKey:reference.projectKey,connectionId:p.profile.connectionId,mode:p.profile.mode,profileDigest:record.execution.profileDigest,physicalConnectionDigest:selected.physicalDigest,connectionConfigurationDigest:selected.configurationDigest,maximumConcurrentJobs:Math.min(selected.installed.maximumConcurrentJobs,capacity.value)};
      const binding=captureProjectCommand(CastingConnectionBindingSchema,{...body,digest:hash(body)},'casting actual installed binding',16_384);
      // A connection may serve multiple installed modes, but this returned view serves only the frozen original mode.
      const transport:HttpTransport=Object.freeze({exchange(request:HttpRequest,context:CallContext){
        if(context.tenantId!==binding.tenantId||context.connectionId!==binding.connectionId||context.modeDigest!==binding.mode.digest)throw new ModelError('CONNECTION_SCOPE','casting frozen mode transport','not_sent');
        return selected.transport.exchange(request,context);
      }});
      signal.throwIfAborted();return {binding,mode,transport};
    }
  });
}
