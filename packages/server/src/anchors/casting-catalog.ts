import {z} from 'zod';
import {ComfyWorkflowTemplate,ModelModeRegistry,type JsonObject} from '@camery/model-modes';
import {freeze} from '@camery/methods';
import {AnchorCastingCatalogSchema,AnchorCastingInstalledCatalogSchema,AnchorCastingProfileEntrySchema,ANCHOR_CASTING_CATALOG_BYTES,type AnchorCastingProfileEntry} from '@camery/ir/anchor-casting';
import {ModeDefinition} from '@camery/model-modes';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {AnchorCastingProfileSchema,ANCHOR_CASTING_PROFILE_BYTES} from './casting-contracts.js';
import {estimateAnchorCastingCost} from './casting-cost.js';
import {ModePinSchema} from '@camery/ir/model-mode';
import {createModeCapabilities} from '../projects/model-capabilities.js';

export const ANCHOR_CASTING_DEPLOYMENT_BYTES=16_777_216;
const Text=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const Id=AnchorCastingCatalogSchema.shape.projectKey;
export const AnchorCastingDeploymentSchema=z.strictObject({schema:z.literal('camery.anchor-casting-deployment/v1'),tenantId:AnchorCastingCatalogSchema.shape.tenantId,
  modes:z.array(ModeDefinition).max(64).refine(values=>new Set(values.map(value=>`${value.id}:${value.version}`)).size===values.length),
  profiles:z.array(z.strictObject({label:Text(256).refine(value=>value.trim().length>0),description:Text(2000),projectKeys:z.array(Id).min(1).max(256).refine(values=>new Set(values).size===values.length),profile:AnchorCastingProfileSchema})).max(128).refine(values=>new Set(values.map(value=>value.profile.id)).size===values.length),
  assessmentModes:z.array(z.strictObject({label:Text(256).refine(value=>value.trim().length>0),description:Text(2000),projectKeys:z.array(Id).min(1).max(256).refine(values=>new Set(values).size===values.length),mode:ModePinSchema})).max(128).optional()
});
export type AnchorCastingDeployment=z.infer<typeof AnchorCastingDeploymentSchema>;
const Selector=z.strictObject({tenantId:Id,projectKey:Id,subjectId:Id});
const Resolve=Selector.extend({profileId:AnchorCastingProfileEntrySchema.shape.id});
function invalid(detail:string):never{throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting installed '+detail);}
type InstalledProfile={profile:z.infer<typeof AnchorCastingProfileSchema>;entry:AnchorCastingProfileEntry};

/** Installed immutable releases and project bindings. No secrets, transport, health request or synthetic generation. */
export function createAnchorCastingCatalog(input:unknown){
  const deployment=captureProjectCommand(AnchorCastingDeploymentSchema,input,'anchor casting installed deployment',ANCHOR_CASTING_DEPLOYMENT_BYTES);
  const registry=new ModelModeRegistry(),byProject=new Map<string,Map<string,InstalledProfile>>();
  for(const mode of deployment.modes)registry.register(mode);
  for(const installed of deployment.profiles){
    const profile=captureProjectCommand(AnchorCastingProfileSchema,installed.profile,'anchor casting complete installed profile',ANCHOR_CASTING_PROFILE_BYTES);
    const mode=registry.resolve(profile.mode),recipe=mode.compiler.anchor;
    if(mode.kind!=='image'||mode.connector.kind!=='comfyui'||mode.connector.profile!==profile.connectorProfile||!recipe||!['identity','appearance','anchorLighting'].every(section=>recipe.sections.includes(section as 'identity'|'appearance'|'anchorLighting')))invalid('mode, connector or required anchor recipe');
    const slots=Object.values(profile.referenceSlots).filter((slot):slot is string=>slot!==null),parameters=[...Object.keys(profile.staticParameters),...Object.values(profile.parameters),...Object.values(profile.referenceParameters)],mapped=new Set(profile.mappings.map(row=>row.parameter));
    if(new Set(slots).size!==slots.length||Object.keys(profile.referenceParameters).length!==slots.length||slots.some(slot=>!Object.hasOwn(profile.referenceParameters,slot))||new Set(parameters).size!==parameters.length||mapped.size!==parameters.length||parameters.some(name=>!mapped.has(name)))invalid('exact reference and workflow parameter coverage');
    if(profile.referenceSlots.style!==null&&!recipe.sections.includes('style'))invalid('style image requires style text in the recipe');
    // Constructor checks only installed API node/mapping shape; it never compiles dummy inputs or calls a remote node.
    new ComfyWorkflowTemplate({workflow:profile.workflow as JsonObject,mappings:profile.mappings});
    const caps=mode.capabilities,cost=estimateAnchorCastingCost(mode,1),blockers:string[]=[];
    if(caps.aspectRatios.value===null||caps.aspectRatios.verification==='unverified')blockers.push('ASPECT_RATIOS_UNKNOWN');else if(caps.aspectRatios.value.length===0)blockers.push('ASPECT_RATIOS_EMPTY');
    if(caps.resolutions.value===null||caps.resolutions.verification==='unverified')blockers.push('RESOLUTIONS_UNKNOWN');else if(caps.resolutions.value.length===0)blockers.push('RESOLUTIONS_EMPTY');
    if(caps.promptLimits.value===null||caps.promptLimits.verification==='unverified')blockers.push('PROMPT_LIMITS_UNKNOWN');
    else if(caps.promptLimits.value.unit==='tokens'&&(caps.promptLimits.value.softMax!==null||caps.promptLimits.value.hardMax!==null))blockers.push('TOKENIZER_REQUIRED');
    if(caps.maxConcurrency.value===null||caps.maxConcurrency.verification==='unverified')blockers.push('CONCURRENCY_UNKNOWN');
    if(slots.length){
      if(caps.maxReferenceImages.value===null||caps.maxReferenceImages.verification==='unverified')blockers.push('REFERENCE_LIMIT_UNKNOWN');else if(slots.length>caps.maxReferenceImages.value)blockers.push('REFERENCE_LIMIT_EXCEEDED');
      if(caps.inputSlots.value===null||caps.inputSlots.verification==='unverified')blockers.push('REFERENCE_SLOTS_UNKNOWN');else if(slots.some(name=>!caps.inputSlots.value!.some(slot=>slot.name===name&&slot.modality==='image')))blockers.push('REFERENCE_SLOT_UNSUPPORTED');
      blockers.push('REFERENCE_TRANSFER_REQUIRED');
    }
    if(cost.status==='unknown')blockers.push('COST_UNKNOWN');
    const entry=captureProjectCommand(AnchorCastingProfileEntrySchema,{id:profile.id,label:installed.label,description:installed.description,mode:profile.mode,
      workflowDigest:projectCommandDigest(profile.workflow,ANCHOR_CASTING_PROFILE_BYTES),configurationDigest:projectCommandDigest(profile,ANCHOR_CASTING_PROFILE_BYTES),rootImage:profile.referenceSlots.root===null?'unavailable':'required',styleImage:profile.referenceSlots.style===null?'unavailable':'required',referenceSlots:profile.referenceSlots,
      supportsView:profile.referenceSlots.root!==null&&recipe.sections.includes('camera'),supportsStyleText:recipe.sections.includes('style'),supportsNotes:recipe.sections.includes('instructions'),sections:recipe.sections,
      capabilities:{aspectRatios:caps.aspectRatios,resolutions:caps.resolutions,maxReferenceImages:caps.maxReferenceImages,inputSlots:caps.inputSlots,maxConcurrency:caps.maxConcurrency,promptLimits:caps.promptLimits},costPerCandidate:cost,blockers,connectionState:'not_probed'
    },'anchor casting installed public profile',65_536);
    for(const projectKey of installed.projectKeys){const project=byProject.get(projectKey)??new Map<string,InstalledProfile>();project.set(profile.id,{profile,entry});if(project.size>32)invalid('project catalog exceeds 32 profiles');byProject.set(projectKey,project);}
  }
  const deploymentDigest=projectCommandDigest(deployment,ANCHOR_CASTING_DEPLOYMENT_BYTES);
  const project=(selector:z.infer<typeof Selector>)=>{if(selector.tenantId!==deployment.tenantId)invalid('tenant binding');return byProject.get(selector.projectKey);};
  const catalogs=new Map<string,z.infer<typeof AnchorCastingInstalledCatalogSchema>>();
  for(const [projectKey,installed] of byProject){
    const entries=[...installed.values()].map(value=>value.entry).toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),catalog={deploymentDigest,profiles:entries};
    captureProjectCommand(AnchorCastingInstalledCatalogSchema,catalog,'complete installed anchor casting project catalog',ANCHOR_CASTING_CATALOG_BYTES-8192);
    // Entries are already detached and frozen; retain shared declarations rather than copying them for every project binding.
    catalogs.set(projectKey,freeze(catalog));
  }
  const profiles=freeze({
    resolve(input:z.infer<typeof Resolve>){const selector=captureProjectCommand(Resolve,input,'anchor casting installed selector',4096),selected=project(selector)?.get(selector.profileId);if(!selected)invalid('project profile binding');return selected.profile;},
    list(input:z.infer<typeof Selector>){const selector=captureProjectCommand(Selector,input,'anchor casting project catalog selector',4096);project(selector);return catalogs.get(selector.projectKey)??freeze({deploymentDigest,profiles:[]});}
  });
  // Return only immutable lookup/compile ports; register() stays private to installation.
  const modes=Object.freeze({resolve:(pin:Parameters<ModelModeRegistry['resolve']>[0])=>registry.resolve(pin),compile:(...args:Parameters<ModelModeRegistry['compile']>)=>registry.compile(...args)});
  const modeCapabilities=createModeCapabilities(deployment.tenantId,deploymentDigest,[...deployment.profiles.map(value=>({projectKeys:value.projectKeys,mode:value.profile.mode,label:value.profile.mode.id,description:'已安装锚点模式的能力声明；执行配置与连接状态另行确认。'})),...(deployment.assessmentModes??[])],modes);
  return Object.freeze({tenantId:deployment.tenantId,deploymentDigest,profiles,modes,modeCapabilities});
}
