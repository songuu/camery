import {z} from 'zod';
import {AccessError} from '@camery/access';
import type {ModelModeRegistry} from '@camery/model-modes';
import {ModePinSchema} from '@camery/ir/model-mode';
import {ModeCapabilityCatalogSchema,ModeCapabilitySnapshotSchema,type ModeCapabilityCatalog,type ModeCapabilitySnapshot} from '@camery/ir/model-shootability';
import {captureProjectCommand} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {freeze} from '@camery/methods';
import {compileAdoptedShotFramePrompt} from './shot-frame-prompt.js';

const Key=ModeCapabilityCatalogSchema.shape.projectKey;
const Scope=z.strictObject({tenantId:Key,projectKey:Key,subjectId:Key});
export interface ModeCapabilityScope{tenantId:string;projectKey:string;subjectId:string}
export interface ModeCapabilitiesPort{
  list(scope:ModeCapabilityScope):{deploymentDigest:string;entries:ModeCapabilityCatalog['entries']};
  resolve(scope:ModeCapabilityScope,mode:z.infer<typeof ModePinSchema>):{deploymentDigest:string;mode:ModeCapabilitySnapshot};
  compileFrame?(scope:ModeCapabilityScope,input:Omit<Parameters<typeof compileAdoptedShotFramePrompt>[0],'registry'>):{deploymentDigest:string;result:ReturnType<typeof compileAdoptedShotFramePrompt>};
}
export interface ModeCapabilityBinding{projectKeys:readonly string[];label:string;description:string;mode:z.infer<typeof ModePinSchema>}
/** Only project-bound installed releases. No workflows, connector settings, credentials or transport leave this port. */
export function createModeCapabilities(tenantId:string,deploymentDigest:string,bindings:readonly ModeCapabilityBinding[],registry:Pick<ModelModeRegistry,'resolve'>&Partial<Pick<ModelModeRegistry,'compile'>>):ModeCapabilitiesPort{
  const byProject=new Map<string,Map<string,ModeCapabilityCatalog['entries'][number]>>(),key=(pin:z.infer<typeof ModePinSchema>)=>JSON.stringify([pin.id,pin.version,pin.digest]);
  for(const binding of bindings){
    const pin=ModePinSchema.parse(binding.mode),definition=registry.resolve(pin);if(!['image','video','lipsync'].includes(definition.kind))throw new ProjectApplicationError('SOURCE_POLICY_MISSING','visual assessment mode kind');
    const mode=ModeCapabilitySnapshotSchema.parse({pin,kind:definition.kind,capabilities:definition.capabilities,layers:Object.keys(definition.compiler)}),entry=freeze({label:binding.label,description:binding.description,mode});
    for(const projectKey of binding.projectKeys){const rows=byProject.get(projectKey)??new Map();rows.set(key(pin),entry);if(rows.size>32)throw new ProjectApplicationError('INPUT_LIMIT','project model capability catalog');byProject.set(projectKey,rows);}
  }
  const catalogs=new Map<string,{deploymentDigest:string;entries:ModeCapabilityCatalog['entries']}>();
  for(const [projectKey,rows] of byProject){const entries=[...rows.values()].toSorted((a,b)=>key(a.mode.pin)<key(b.mode.pin)?-1:key(a.mode.pin)>key(b.mode.pin)?1:0),captured=captureProjectCommand(ModeCapabilityCatalogSchema,{contractVersion:1,projectKey,available:true,deploymentDigest,entries,meaning:'installed_capability_declarations_only',connectionState:'not_probed'},'complete project capability declarations',524288);catalogs.set(projectKey,freeze({deploymentDigest,entries:captured.entries}));}
  const scope=(input:ModeCapabilityScope)=>{const value=captureProjectCommand(Scope,input,'project capability selector',4096);if(value.tenantId!==tenantId)throw new AccessError('FORBIDDEN');return value;};
  return Object.freeze({... (registry.compile?{compileFrame(input:ModeCapabilityScope,request:Omit<Parameters<typeof compileAdoptedShotFramePrompt>[0],'registry'>){const value=scope(input),pin=ModePinSchema.parse(request.mode);if(!catalogs.get(value.projectKey)?.entries.some(row=>key(row.mode.pin)===key(pin)))throw new ProjectApplicationError('CONFLICT','exact project-bound frame mode is not installed');const result=compileAdoptedShotFramePrompt({...request,mode:pin,registry:{resolve:registry.resolve.bind(registry),compile:registry.compile!.bind(registry)}});return freeze({deploymentDigest,result});}}:{}),list(input:ModeCapabilityScope){const value=scope(input);return catalogs.get(value.projectKey)??freeze({deploymentDigest,entries:[]});},resolve(input:ModeCapabilityScope,requested:z.infer<typeof ModePinSchema>){const value=scope(input),pin=ModePinSchema.parse(requested),entry=catalogs.get(value.projectKey)?.entries.find(row=>key(row.mode.pin)===key(pin));if(!entry)throw new ProjectApplicationError('CONFLICT','exact project-bound mode is not installed');return freeze({deploymentDigest,mode:entry.mode});}});
}
