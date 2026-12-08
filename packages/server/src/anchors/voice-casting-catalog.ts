import {z} from 'zod';
import {ComfyWorkflowTemplate,ModelModeRegistry,ModeDefinition,type JsonObject} from '@camery/model-modes';
import {freeze} from '@camery/methods';
import {VoiceCastingCatalogSchema,VoiceCastingInstalledCatalogSchema,VoiceCastingProfileEntrySchema,VOICE_CASTING_CATALOG_BYTES,type VoiceCastingProfileEntry} from '@camery/ir/voice-casting-catalog';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingProfileSchema,VOICE_CASTING_PROFILE_BYTES} from './voice-casting-contracts.js';
import {estimateVoiceCastingCost} from './voice-casting-cost.js';

export const VOICE_CASTING_DEPLOYMENT_BYTES=16_777_216;
const Text=(maximum:number)=>z.string().max(maximum).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const Id=VoiceCastingCatalogSchema.shape.projectKey;
export const VoiceCastingDeploymentSchema=z.strictObject({schema:z.literal('camery.voice-casting-deployment/v1'),tenantId:VoiceCastingCatalogSchema.shape.tenantId,
  modes:z.array(ModeDefinition).max(64).refine(values=>new Set(values.map(value=>`${value.id}:${value.version}`)).size===values.length),
  profiles:z.array(z.strictObject({label:Text(256).refine(value=>value.trim().length>0),description:Text(2000),projectKeys:z.array(Id).min(1).max(256).refine(values=>new Set(values).size===values.length),profile:VoiceCastingProfileSchema})).max(128).refine(values=>new Set(values.map(value=>value.profile.id)).size===values.length)
});
export type VoiceCastingDeployment=z.infer<typeof VoiceCastingDeploymentSchema>;
const Selector=z.strictObject({tenantId:Id,projectKey:Id,subjectId:Id}),Resolve=Selector.extend({profileId:VoiceCastingProfileEntrySchema.shape.id});
type Installed={profile:z.infer<typeof VoiceCastingProfileSchema>;entry:VoiceCastingProfileEntry};
function invalid(context:string):never{throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice installed '+context);}

/** Source-only installation of immutable project declarations. No SQL, transport, probe or sample synthesis. */
export function createVoiceCastingCatalog(input:unknown){
  const deployment=captureProjectCommand(VoiceCastingDeploymentSchema,input,'complete voice installed deployment',VOICE_CASTING_DEPLOYMENT_BYTES),registry=new ModelModeRegistry(),byProject=new Map<string,Map<string,Installed>>();
  for(const mode of deployment.modes)registry.register(mode);
  for(const installed of deployment.profiles){
    const profile=captureProjectCommand(VoiceCastingProfileSchema,installed.profile,'complete voice installed profile',VOICE_CASTING_PROFILE_BYTES),mode=registry.resolve(profile.mode),recipe=mode.compiler.speech;
    // Bound the full release used later by the original preparation/record codec, not only the public evidence projection.
    captureProjectCommand(ModeDefinition,mode,'complete voice installed mode',VOICE_CASTING_PROFILE_BYTES);
    if(mode.kind!=='tts'||mode.connector.kind!=='comfyui'||mode.connector.profile!==profile.connectorProfile||!recipe||!recipe.sections.includes('identity')||!recipe.sections.includes('instructions'))invalid('mode, connector or required speech channels');
    const slots=Object.values(profile.referenceSlots).filter((slot):slot is string=>slot!==null),names=[...Object.keys(profile.staticParameters),profile.parameters.text,profile.parameters.instructions,...(profile.parameters.seed?[profile.parameters.seed]:[]),...(profile.pronunciation?[profile.pronunciation.parameter]:[]),...Object.values(profile.referenceParameters)],mapped=new Set(profile.mappings.map(mapping=>mapping.parameter));
    if(new Set(slots).size!==slots.length||Object.keys(profile.referenceParameters).length!==slots.length||slots.some(slot=>!Object.hasOwn(profile.referenceParameters,slot))||new Set(names).size!==names.length||mapped.size!==names.length||names.some(name=>!mapped.has(name)))invalid('complete audio slots and nonoverlapping workflow parameters');
    const output=profile.workflow[profile.output.nodeId];if(!output||typeof output!=='object'||Array.isArray(output))invalid('declared audio output node');
    new ComfyWorkflowTemplate({workflow:profile.workflow as JsonObject,mappings:profile.mappings});
    const capabilities=mode.capabilities,cost=estimateVoiceCastingCost(mode,1),blockers:string[]=[];
    if(capabilities.promptLimits.value===null||capabilities.promptLimits.verification==='unverified')blockers.push('PROMPT_LIMITS_UNKNOWN');
    else if(capabilities.promptLimits.value.unit==='tokens'&&(capabilities.promptLimits.value.softMax!==null||capabilities.promptLimits.value.hardMax!==null))blockers.push('TOKENIZER_REQUIRED');
    if(capabilities.maxConcurrency.value===null||capabilities.maxConcurrency.verification==='unverified')blockers.push('CONCURRENCY_UNKNOWN');
    if(slots.length){
      if(capabilities.inputSlots.value===null||capabilities.inputSlots.verification==='unverified')blockers.push('AUDIO_INPUT_SLOTS_UNKNOWN');
      else if(slots.some(name=>!capabilities.inputSlots.value!.some(slot=>slot.name===name&&slot.modality==='audio')))blockers.push('AUDIO_INPUT_SLOT_UNSUPPORTED');
      blockers.push('AUDIO_REFERENCE_TRANSFER_REQUIRED');
    }
    if(cost.status==='unknown')blockers.push('COST_UNKNOWN');
    const entry=captureProjectCommand(VoiceCastingProfileEntrySchema,{id:profile.id,label:installed.label,description:installed.description,mode:profile.mode,configurationDigest:projectCommandDigest(profile,VOICE_CASTING_PROFILE_BYTES),workflowDigest:projectCommandDigest(profile.workflow,VOICE_CASTING_PROFILE_BYTES),audio:profile.output.audio,
      seed:profile.parameters.seed===null?'unavailable':'required',rootAudio:profile.referenceSlots.identity===null?'unavailable':'required',cloneAudio:profile.referenceSlots.clone===null?'unavailable':'required',referenceSlots:profile.referenceSlots,pronunciation:profile.pronunciation?.format??'unavailable',
      supportsView:profile.referenceSlots.identity!==null,supportsEmotion:recipe.sections.includes('expression'),instructionSections:recipe.sections,
      capabilities:{inputSlots:capabilities.inputSlots,maxConcurrency:capabilities.maxConcurrency,promptLimits:capabilities.promptLimits},costPerCandidate:cost,blockers,connectionState:'not_probed'},'voice installed public declaration',65_536);
    for(const projectKey of installed.projectKeys){const project=byProject.get(projectKey)??new Map<string,Installed>();project.set(profile.id,{profile,entry});if(project.size>32)invalid('project catalog exceeds 32 profiles');byProject.set(projectKey,project);}
  }
  const deploymentDigest=projectCommandDigest(deployment,VOICE_CASTING_DEPLOYMENT_BYTES),catalogs=new Map<string,z.infer<typeof VoiceCastingInstalledCatalogSchema>>();
  for(const [projectKey,installed] of byProject){const profiles=[...installed.values()].map(value=>value.entry).toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),catalog={deploymentDigest,profiles};captureProjectCommand(VoiceCastingInstalledCatalogSchema,catalog,'complete voice project catalog',VOICE_CASTING_CATALOG_BYTES-8192);catalogs.set(projectKey,freeze(catalog));}
  function project(selector:z.infer<typeof Selector>){if(selector.tenantId!==deployment.tenantId)invalid('project tenant');return byProject.get(selector.projectKey);}
  const profiles=freeze({
    resolve(input:z.infer<typeof Resolve>){const selector=captureProjectCommand(Resolve,input,'voice installed profile selector',4096),profile=project(selector)?.get(selector.profileId);if(!profile)invalid('project profile binding');return profile.profile;},
    list(input:z.infer<typeof Selector>){const selector=captureProjectCommand(Selector,input,'voice installed catalog selector',4096);project(selector);return catalogs.get(selector.projectKey)??freeze({deploymentDigest,profiles:[]});}
  });
  const modes=Object.freeze({resolve:(pin:Parameters<ModelModeRegistry['resolve']>[0])=>registry.resolve(pin),compile:(...args:Parameters<ModelModeRegistry['compile']>)=>registry.compile(...args)});
  return Object.freeze({tenantId:deployment.tenantId,deploymentDigest,profiles,modes});
}
