import {z} from 'zod';
import {NodeHttpTransport,type HttpTransport,type CallContext,type HttpRequest,ModelError} from '@camery/model-modes';
import {AnchorCastingConnectionsSchema} from './casting-connections.js';
import {VoiceCastingTaskReferenceSchema,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {createVoiceCastingCatalog} from './voice-casting-catalog.js';
import {VOICE_CASTING_PROFILE_BYTES} from './voice-casting-contracts.js';
import {captureVoiceCastingRecord,type VoiceCastingRecord} from './voice-casting-record.js';
import {VoiceCastingConnectionBindingSchema} from './voice-casting-execution.js';

export const VoiceCastingConnectionsSchema=AnchorCastingConnectionsSchema.extend({schema:z.literal('camery.voice-casting-connections/v1')});
export const VOICE_CASTING_CONNECTIONS_BYTES=1_048_576;
export type VoiceCastingConnections=z.infer<typeof VoiceCastingConnectionsSchema>;
const Connection=VoiceCastingConnectionsSchema.shape.connections.element;
const hash=(input:unknown,bytes=1_048_576)=>projectCommandDigest(input,bytes,'casting installed connection identity');
function fail(detail:string):never{throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice casting connection '+detail);}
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
export function voiceCastingInstalledConnectionIdentity(tenantInput:string,connectionInput:z.infer<typeof Connection>){
  const tenantId=captureProjectCommand(VoiceCastingConnectionsSchema.shape.tenantId,tenantInput,'voice installed connection tenant',1024),original=captureProjectCommand(Connection,connectionInput,'voice complete installed connection',VOICE_CASTING_CONNECTIONS_BYTES),installed=captureProjectCommand(Connection,{...original,baseUrl:endpoint(original.baseUrl)},'voice canonical installed connection',VOICE_CASTING_CONNECTIONS_BYTES);
  return Object.freeze({installed,physicalDigest:hash({contractVersion:1,kind:'comfyui',tenantId,instanceId:installed.instanceId}),configurationDigest:hash({contractVersion:1,kind:'comfyui',tenantId,connection:installed})});
}
export function createVoiceCastingConnections(input:{deployment:unknown;connections:unknown}){
  const config=captureProjectCommand(VoiceCastingConnectionsSchema,input.connections,'voice casting worker connections',VOICE_CASTING_CONNECTIONS_BYTES),catalog=createVoiceCastingCatalog(input.deployment);
  if(config.tenantId!==catalog.tenantId)fail('deployment tenant');
  const byConnection=new Map<string,{installed:z.infer<typeof Connection>;physicalDigest:string;configurationDigest:string;transport:HttpTransport}>(),instances=new Set<string>(),endpoints=new Set<string>();
  for(const original of config.connections){
    const {installed,physicalDigest,configurationDigest}=voiceCastingInstalledConnectionIdentity(config.tenantId,original),baseUrl=installed.baseUrl;
    if(instances.has(installed.instanceId)||endpoints.has(baseUrl))fail('one logical namespace per physical instance and endpoint');
    instances.add(installed.instanceId);endpoints.add(baseUrl);
    // Stable capacity namespace excludes policy/mode limits. Full endpoint/policy identity is bound separately for replay.
    let node:NodeHttpTransport;
    try{node=new NodeHttpTransport({tenantId:config.tenantId,connectionId:installed.connectionId,baseUrl,...installed.http});}
    catch{fail('HTTP policy declaration');}
    const exchange=node.exchange.bind(node),transport:HttpTransport=Object.freeze({exchange});
    byConnection.set(installed.connectionId,{installed,physicalDigest,configurationDigest,transport});
  }
  return Object.freeze({
    async resolve(referenceInput:VoiceCastingTaskReference,recordInput:VoiceCastingRecord,signal:AbortSignal){
      signal.throwIfAborted();
      const reference=captureProjectCommand(VoiceCastingTaskReferenceSchema,referenceInput,'voice original connection reference',8192);
      if(reference.tenantId!==config.tenantId)fail('tenant binding');
      const record=captureVoiceCastingRecord(recordInput,{tenantId:reference.tenantId,projectKey:reference.projectKey,preparationId:reference.preparationId,subjectId:reference.subjectId,authorId:reference.authorId,target:{tenantId:reference.nativeTenantId,projectId:reference.nativeProjectId}}),p=record.preparation;
      if(record.recordDigest!==reference.recordDigest||p.digest!==reference.preparationDigest)fail('original preparation digests');
      const selected=byConnection.get(p.profile.connectionId);
      if(!selected||!selected.installed.projectKeys.includes(reference.projectKey)||!selected.installed.connectorProfiles.includes(record.execution.profile.connectorProfile))fail('project and connector binding');
      const profile=catalog.profiles.resolve({tenantId:reference.tenantId,projectKey:reference.projectKey,subjectId:reference.subjectId,profileId:p.profile.id});
      if(hash(profile,VOICE_CASTING_PROFILE_BYTES)!==record.execution.profileDigest)fail('exact original installed profile required');
      const mode=catalog.modes.resolve(p.profile.mode),capacity=mode.capabilities.maxConcurrency;
      if(mode.kind!=='tts'||mode.connector.kind!=='comfyui'||mode.connector.profile!==profile.connectorProfile||capacity.value===null||capacity.verification==='unverified')fail('TTS mode and declared concurrency');
      const body={contractVersion:1 as const,tenantId:reference.tenantId,projectKey:reference.projectKey,connectionId:p.profile.connectionId,mode:p.profile.mode,profileDigest:record.execution.profileDigest,physicalConnectionDigest:selected.physicalDigest,connectionConfigurationDigest:selected.configurationDigest,maximumConcurrentJobs:Math.min(selected.installed.maximumConcurrentJobs,capacity.value)};
      const binding=captureProjectCommand(VoiceCastingConnectionBindingSchema,{...body,digest:hash(body)},'voice actual installed binding',16_384);
      // A connection may serve multiple installed modes, but this returned view serves only the frozen original mode.
      const transport:HttpTransport=Object.freeze({exchange(request:HttpRequest,context:CallContext){
        if(context.tenantId!==binding.tenantId||context.connectionId!==binding.connectionId||context.modeDigest!==binding.mode.digest)throw new ModelError('CONNECTION_SCOPE','voice frozen mode transport','not_sent');
        return selected.transport.exchange(request,context);
      }});
      signal.throwIfAborted();return {binding,mode,transport};
    }
  });
}
