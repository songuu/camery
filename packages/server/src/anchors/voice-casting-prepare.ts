import {z} from 'zod';
import {freeze} from '@camery/methods';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ComfyWorkflowTemplate,ModeDefinition,type ModelModeRegistry,type JsonObject} from '@camery/model-modes';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {prepareVoiceAuditionContext} from '@camery/ir/voice-audition-context';
import {AnchorNativePreparationError} from '@camery/ir/anchor-native-prepare';
import {createAnchorNativeSources} from '@camery/ir/anchor-native-sources';
import {VoiceCastingCommandSchema,VoiceCastingPreparationSchema,VOICE_CASTING_COMMAND_BYTES,VOICE_CASTING_PLAN_BYTES,type VoiceCastingPreparation} from '@camery/ir/voice-casting';
import type {StoredVersionState,VersionProjectKey} from '@camery/versioning/node';
import {projectCommandDigest} from '../projects/project-command-data.js';
import {VoiceCastingProfileSchema,VoiceCastingPreparationError,VoiceCastingWavMimeSchema,VOICE_CASTING_PROFILE_BYTES,VOICE_CASTING_EXECUTION_BYTES} from './voice-casting-contracts.js';
import {estimateVoiceCastingCost} from './voice-casting-cost.js';
import {compileVoiceCastingInstructions} from './voice-casting-instructions.js';
import {voiceCastingBlockers} from './voice-casting-policy.js';

const HOST_BYTES=67_108_864;
const Scope=VoiceCastingPreparationSchema.pick({tenantId:true,projectKey:true,subjectId:true,authorId:true});
const VersionKey=z.strictObject({tenantId:VoiceCastingPreparationSchema.shape.source.shape.nativeTenantId,projectId:VoiceCastingPreparationSchema.shape.source.shape.projectId});
function fail(code:VoiceCastingPreparationError['code'],context:string):never{throw new VoiceCastingPreparationError(code,context);}
function capture<T>(input:T,bytes:number,context:string):T{
  try{return snapshotJson(input,bytes,100_000);}catch(problem){fail(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT',context);}
}
function parsed<Schema extends z.ZodType>(schema:Schema,input:unknown,bytes:number,context:string):z.infer<Schema>{
  const result=schema.safeParse(capture(input,bytes,context));if(!result.success)fail('INVALID_INPUT',context);return result.data;
}
const digest=(input:unknown,bytes:number)=>projectCommandDigest(input,bytes,'voice casting frozen input');

/** Trusted host preparation only. No network, identity allocation, persistence, quota or TTS invocation. */
export function prepareVoiceCasting(input:{tenantId:string;projectKey:string;subjectId:string;authorId:string;target:VersionProjectKey;stored:StoredVersionState;command:unknown;profile:unknown;observedAt:string;modes:Pick<ModelModeRegistry,'resolve'|'compile'>}){
  const scope=parsed(Scope,{tenantId:input.tenantId,projectKey:input.projectKey,subjectId:input.subjectId,authorId:input.authorId},4096,'trusted voice owner scope'),target=parsed(VersionKey,input.target,4096,'trusted voice native binding');
  const observedAt=parsed(z.iso.datetime({precision:3}),input.observedAt,1024,'trusted preparation observation time');
  const command=parsed(VoiceCastingCommandSchema,input.command,VOICE_CASTING_COMMAND_BYTES,'complete voice casting command'),profile=parsed(VoiceCastingProfileSchema,input.profile,VOICE_CASTING_PROFILE_BYTES,'installed voice profile');
  const stored=capture(input.stored,HOST_BYTES,'trusted native voice store'),head=parsed(StoryboardPackageV09,stored.state.head,HOST_BYTES,'adopted native voice head');
  // Business project keys and native project ULIDs are separate namespaces, bound only by the trusted host.
  if(target.projectId!==head.project.id||command.source.expectedProjectId!==head.project.id)fail('CONFLICT','native voice project binding');
  if(profile.id!==command.profileId||digest(profile.mode,4096)!==digest(command.mode,4096)||digest(profile,VOICE_CASTING_PROFILE_BYTES)!==command.expectedProfileDigest)fail('PROFILE_MISMATCH','installed voice profile and exact configuration pin');
  const mode=parsed(ModeDefinition,input.modes.resolve(command.mode),VOICE_CASTING_PROFILE_BYTES,'installed immutable TTS mode');
  if(digest(mode,VOICE_CASTING_PROFILE_BYTES)!==command.mode.digest)fail('PROFILE_MISMATCH','installed TTS release digest');
  if(mode.kind!=='tts'||mode.connector.kind!=='comfyui'||mode.connector.profile!==profile.connectorProfile)fail('UNSUPPORTED_MODE','TTS mode and bound Comfy connector profile');
  if(digest(command.audio,4096)!==digest(profile.output.audio,4096))fail('PROFILE_MISMATCH','installed audio output specification');
  const outputNode=profile.workflow[profile.output.nodeId];if(!outputNode||typeof outputNode!=='object'||Array.isArray(outputNode))fail('PROFILE_MISMATCH','declared audio output workflow node');
  let context:ReturnType<typeof prepareVoiceAuditionContext>;
  try{context=prepareVoiceAuditionContext({projectKey:scope.projectKey,head,writeVersion:stored.writeVersion,command:command.source,history:stored.state.revisions});}
  catch(problem){if(!(problem instanceof AnchorNativePreparationError))throw problem;fail(problem.code==='NOT_FOUND'?'STALE_SOURCE':problem.code,problem.context);}
  const currentRoot=head.anchors.find(root=>root.id===context.voiceRoot.id);
  if(!currentRoot||currentRoot.version!==context.voiceRoot.version)fail('STALE_SOURCE','new voice candidates require the current exact root');
  if(context.voiceView&&!head.anchor_views.some(view=>view.id===context.voiceView!.id&&view.version===context.voiceView!.version))fail('STALE_SOURCE','new voice candidates require the current exact view target');
  const root=context.voiceRoot,spec=root.production;if(spec?.kind!=='voice')fail('INVALID_INPUT','structured voice root');
  const rootLock=context.voiceView?head.locks.find(lock=>lock.target===root.id&&(lock.fields.length===0||lock.fields.includes('asset'))):undefined;
  if(context.voiceView&&!rootLock)fail('CONFLICT','derived voice requires an actual native lock covering root audio');
  const readSet=new Map(context.source.readSet.map(pin=>[pin.id,pin]));if(rootLock)readSet.set(rootLock.id,{id:rootLock.id,version:rootLock.version});
  const sources=createAnchorNativeSources({head,history:stored.state.revisions,retainedSources:command.source.retainedSources??[],onCurrent:pin=>readSet.set(pin.id,pin),fail:(code,detail)=>fail(code==='NOT_FOUND'?'STALE_SOURCE':code,detail)});
  // Resolve the original target tree so explicit source choices remain subject to the existing used-choice boundary.
  if(context.voiceView)sources.view(context.voiceView);else sources.root(root);
  if(command.source.utterance.kind==='line')sources.line(command.source.utterance.line);
  const references:VoiceCastingPreparation['references']=[];
  function reference(role:'identity'|'clone',asset:NonNullable<typeof root.asset>,slot:string|null){
    if(!slot)fail('PROFILE_MISMATCH','installed audio reference slot for '+role);
    const inherited=(command.source.retainedSources??[]).some(choice=>choice.pin.collection==='anchors'&&choice.pin.id===root.id&&choice.pin.version===root.version||context.voiceView&&choice.pin.collection==='anchor_views'&&choice.pin.id===context.voiceView.id&&choice.pin.version===context.voiceView.version);
    const original=sources.asset(asset,!!inherited,'audio');if(!original||original.status!=='ready'||!VoiceCastingWavMimeSchema.safeParse(original.file.mime_type).success)fail('UNSUPPORTED_MODE','audio reference requires a declared WAV transfer adapter');
    const slots=mode.capabilities.inputSlots;if(slots.verification==='unverified'||slots.value===null||!slots.value.some(value=>value.name===slot&&value.modality==='audio'))fail('UNSUPPORTED_MODE','declared audio input slot '+slot);
    references.push({role,asset,slot,rank:references.length,plannedInputName:`camery-voice-${asset.sha256}.wav`,transferState:'required_before_submit'});
  }
  if(command.useRootAudio){if(!root.asset)fail('PROFILE_MISMATCH','selected root identity audio is absent');reference('identity',root.asset,profile.referenceSlots.identity);}
  if(spec.source.kind==='cloned')reference('clone',spec.source.referenceAudio,profile.referenceSlots.clone);
  sources.assertUsed();
  if(new Set(references.map(value=>value.slot)).size!==references.length)fail('PROFILE_MISMATCH','voice reference roles require distinct explicit slots');
  if(context.pronunciation.matches.length&&!profile.pronunciation)fail('PROFILE_MISMATCH','the full literal pronunciation hints require an installed adapter');
  if(command.seeds.some(seed=>profile.parameters.seed===null?seed!==null:seed===null))fail('PROFILE_MISMATCH','fixed seeds must match the installed workflow declaration');
  const instructions=compileVoiceCastingInstructions(context,command.notes,mode,input.modes,command.mode);
  const parameters=[...Object.keys(profile.staticParameters),profile.parameters.text,profile.parameters.instructions,...(profile.parameters.seed?[profile.parameters.seed]:[]),...(profile.pronunciation?[profile.pronunciation.parameter]:[]),...Object.values(profile.referenceParameters)],mapped=new Set(profile.mappings.map(value=>value.parameter));
  if(new Set(parameters).size!==parameters.length||parameters.length!==mapped.size||parameters.some(parameter=>!mapped.has(parameter)))fail('PROFILE_MISMATCH','exact nonoverlapping voice workflow parameter coverage');
  if(Object.keys(profile.referenceParameters).length!==references.length||Object.keys(profile.referenceParameters).some(slot=>!references.some(value=>value.slot===slot)))fail('PROFILE_MISMATCH','exact selected audio references and workflow mappings');
  const template=new ComfyWorkflowTemplate({workflow:profile.workflow as JsonObject,mappings:profile.mappings});
  const commandDigest=digest(command,VOICE_CASTING_COMMAND_BYTES),profileDigest=digest(profile,VOICE_CASTING_PROFILE_BYTES),contextDigest=digest(context,VOICE_CASTING_PLAN_BYTES);
  const source={nativeTenantId:target.tenantId,projectId:head.project.id,packageId:head.package_id,packageDigest:digest(head,HOST_BYTES),contextDigest,observedAt,readSet:[...readSet.values()].toSorted((a,b)=>a.id.localeCompare(b.id)),root:{id:root.id,version:root.version},rootLock:rootLock?{id:rootLock.id,version:rootLock.version}:null};
  const occupied=new Set<string>([head.package_id,head.project.id]);
  const collect=(value:unknown):void=>{if(Array.isArray(value)){for(const row of value)collect(row);}else if(value&&typeof value==='object')for(const [key,child] of Object.entries(value)){if(['id','op_id','lock_id'].includes(key)&&typeof child==='string')occupied.add(child);else collect(child);}};
  collect(head);for(const row of stored.state.revisions){occupied.add(row.object_id);collect(row.value);}for(const row of stored.state.changes){occupied.add(row.request.id);for(const id of row.generated_ids)occupied.add(id);collect(row.request);}
  if([command.preparationId,...command.candidateIds].some(id=>occupied.has(id)))fail('CONFLICT','voice intent identities collide with current, historical or candidate native objects');
  const pronunciation={format:'camery.voice-pronunciation/1' as const,matches:context.pronunciation.matches};
  const candidates=command.candidateIds.map((id,index)=>{
    const seed=command.seeds[index];if(seed===undefined)fail('INVALID_INPUT','missing original candidate seed declaration');
    const values:JsonObject={...profile.staticParameters,[profile.parameters.text]:context.utterance.text,[profile.parameters.instructions]:instructions.text};
    if(profile.parameters.seed)values[profile.parameters.seed]=seed;if(profile.pronunciation)values[profile.pronunciation.parameter]=JSON.parse(JSON.stringify(pronunciation)) as JsonObject;
    for(const value of references)values[profile.referenceParameters[value.slot]!]=value.plannedInputName;
    const compiledWorkflowDigest=digest(template.compile(values),VOICE_CASTING_PROFILE_BYTES),callKey=`${command.preparationId}-voice-${index}`;
    const requestDigest=digest({scope,source,commandDigest,profileDigest,candidate:{id,index,seed,callKey,compiledWorkflowDigest},references},VOICE_CASTING_PLAN_BYTES);
    return {id,index,seed,callKey,requestDigest,compiledWorkflowDigest,expectedAudio:1 as const,parameters:values};
  });
  const cost=estimateVoiceCastingCost(mode,candidates.length);
  const blockers=voiceCastingBlockers({context,mode,cost,budgetCap:command.budgetCap,observedAt,referenceCount:references.length});
  const body={contractVersion:1 as const,preparationId:command.preparationId,commandDigest,...scope,source,context,profile:{id:profile.id,connectionId:profile.connectionId,mode:command.mode,configurationDigest:profileDigest,workflowDigest:digest(profile.workflow,VOICE_CASTING_PROFILE_BYTES),compilerVersion:'camery.voice-casting/1' as const,outputNodeId:profile.output.nodeId},spokenText:context.utterance.text,instructions:{layer:'speech' as const,text:instructions.text,warnings:instructions.warnings},pronunciation,references,audio:command.audio,candidates:candidates.map(({parameters:_parameters,...candidate})=>candidate),cost,budgetCap:command.budgetCap,blockers,status:'prepared_only' as const,queueState:'not_enqueued' as const,budgetState:'not_reserved' as const,mediaState:'not_generated' as const,connectionState:'not_probed' as const};
  const preparation=parsed(VoiceCastingPreparationSchema,{...body,digest:digest(body,VOICE_CASTING_PLAN_BYTES)},VOICE_CASTING_PLAN_BYTES,'complete voice preparation');
  const execution=capture({command,profile,profileDigest,modeDefinition:mode,candidates},VOICE_CASTING_EXECUTION_BYTES,'private voice workflow execution input');
  return freeze({preparation,execution});
}
