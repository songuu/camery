import {z} from 'zod';
import {freeze} from '@camery/methods';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ComfyWorkflowTemplate,type ModelModeRegistry,type JsonObject} from '@camery/model-modes';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {createAnchorNativeSources} from '@camery/ir/anchor-native-sources';
import {anchorProductionDescription,sceneOrientationDescription,sceneViewRootIssue,type SceneViewOrientation} from '@camery/ir/anchor-production';
import {validatePackage} from '@camery/ir';
import {AnchorCastingCommandSchema,AnchorCastingPreparationSchema,AnchorCastingAppearanceSchema,ANCHOR_CASTING_COMMAND_BYTES,ANCHOR_CASTING_PLAN_BYTES,type AnchorCastingPreparation,type AnchorCastingAppearance} from '@camery/ir/anchor-casting';
import type {StoredVersionState,VersionProjectKey} from '@camery/versioning/node';
import {projectCommandDigest} from '../projects/project-command-data.js';
import {AnchorCastingProfileSchema,AnchorCastingPreparationError,ANCHOR_CASTING_PROFILE_BYTES,ANCHOR_CASTING_EXECUTION_BYTES} from './casting-contracts.js';
import {castingCandidateRequestDigest} from './casting-identity.js';
import {estimateAnchorCastingCost} from './casting-cost.js';

const HOST_BYTES=67_108_864,PROFILE_BYTES=ANCHOR_CASTING_PROFILE_BYTES,EXECUTION_BYTES=ANCHOR_CASTING_EXECUTION_BYTES;
const NEUTRAL_LIGHTING='中性均匀平光，清晰展示身份与形体；不加入戏剧性光影。';
function fail(code:AnchorCastingPreparationError['code'],context:string):never{throw new AnchorCastingPreparationError(code,context);}
function capture<T>(input:T,bytes:number,context:string):T{
  try{return snapshotJson(input,bytes,100_000);}catch(error){return fail(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT',context);}
}
function parsed<S extends z.ZodType>(schema:S,input:unknown,bytes:number,context:string):z.infer<S>{
  const result=schema.safeParse(capture(input,bytes,context));if(!result.success)fail('INVALID_INPUT',context);return result.data;
}
const fingerprint=(input:unknown,bytes:number)=>projectCommandDigest(input,bytes,'anchor casting frozen input');
const Scope=AnchorCastingPreparationSchema.pick({tenantId:true,projectKey:true,subjectId:true,authorId:true});
const VersionKey=z.strictObject({tenantId:AnchorCastingPreparationSchema.shape.source.shape.nativeTenantId,projectId:AnchorCastingPreparationSchema.shape.source.shape.projectId});
const WriteVersion=z.int().positive().max(Number.MAX_SAFE_INTEGER);

function gcd(a:number,b:number):number{while(b!==0){const remainder=a%b;a=b;b=remainder;}return a;}

/**
 * Pure host preparation. The caller supplies an already bound native store and installed profile/registry.
 * It never allocates IDs, persists, reserves budget, stages files or invokes a transport.
 */
export function prepareAnchorCasting(input:{
  tenantId:string;projectKey:string;subjectId:string;authorId:string;
  target:VersionProjectKey;stored:StoredVersionState;command:unknown;profile:unknown;
  modes:Pick<ModelModeRegistry,'resolve'|'compile'>;
}){
  const scope=parsed(Scope,{tenantId:input.tenantId,projectKey:input.projectKey,subjectId:input.subjectId,authorId:input.authorId},4096,'trusted host scope');
  const target=parsed(VersionKey,input.target,4096,'trusted native project binding');
  const command=parsed(AnchorCastingCommandSchema,input.command,ANCHOR_CASTING_COMMAND_BYTES,'casting intent');
  const profile=parsed(AnchorCastingProfileSchema,input.profile,PROFILE_BYTES,'installed casting profile');
  const stored=capture(input.stored,HOST_BYTES,'trusted native store');
  const head=parsed(StoryboardPackageV09,stored.state.head,HOST_BYTES,'adopted native v09 source');
  const writeVersion=parsed(WriteVersion,stored.writeVersion,1024,'native write version');
  // Business tenant keys and native tenant ULIDs have separate namespaces; the trusted host owns their mapping.
  if(target.projectId!==head.project.id||command.expectedProjectId!==head.project.id)fail('CONFLICT','host native project binding');
  if(head.revision.status!=='adopted'||head.revision.number!==command.expectedSnapshotRevision||writeVersion!==command.expectedWriteVersion)fail('STALE_SOURCE','adopted snapshot and write expectations');
  const report=validatePackage(head);if(!report.valid)fail('INVALID_GRAPH','native source package');
  if(profile.id!==command.profileId||fingerprint(profile.mode,4096)!==fingerprint(command.mode,4096))fail('PROFILE_MISMATCH','installed profile and immutable mode pin');
  if(command.expectedProfileDigest!==undefined&&command.expectedProfileDigest!==fingerprint(profile,PROFILE_BYTES))fail('PROFILE_MISMATCH','selected installed configuration changed');
  const mode=input.modes.resolve(command.mode);
  if(mode.kind!=='image'||mode.connector.kind!=='comfyui'||mode.connector.profile!==profile.connectorProfile)fail('UNSUPPORTED_MODE','image mode and bound Comfy connector profile');
  const divisor=gcd(command.resolution.width,command.resolution.height);
  if(command.aspectRatio!==`${command.resolution.width/divisor}:${command.resolution.height/divisor}`)fail('INVALID_INPUT','aspect ratio must match reduced pixel dimensions');

  // Reuse native history resolution. The command cannot provide historical objects or local file paths.
  const readSet=new Map<string,{id:string;version:number}>();
  const sources=createAnchorNativeSources({head,history:stored.state.revisions,retainedSources:command.retainedSources??[],onCurrent:ref=>readSet.set(ref.id,ref),fail});
  let rootId:string,rootVersion:number,viewText:string|undefined,sceneOrientation:SceneViewOrientation|undefined;
  if(command.target.kind==='view'){
    const view=head.anchor_views.find(row=>row.id===command.target.id);
    if(!view||view.version!==command.target.version)fail('STALE_SOURCE','current derived view target');
    readSet.set(view.id,{id:view.id,version:view.version});rootId=view.root.id;rootVersion=view.root.version;viewText=view.view;sceneOrientation=view.sceneOrientation;
  }else{rootId=command.target.id;rootVersion=command.target.version;}
  const currentRoot=head.anchors.find(row=>row.id===rootId);
  if(!currentRoot||currentRoot.version!==rootVersion)fail('STALE_SOURCE','casting target must use the current exact root version');
  const root=sources.root({id:rootId,version:rootVersion});
  const sceneViewIssue=sceneViewRootIssue(sceneOrientation?{sceneOrientation}:{},root);if(sceneViewIssue)fail('INVALID_GRAPH',sceneViewIssue);
  if(sceneOrientation&&root.production?.kind==='scene'){
    const inherited=(command.retainedSources??[]).some(value=>value.pin.collection==='anchors'&&value.pin.id===root.id&&value.pin.version===root.version);
    const context=sources.scene(root.production,inherited);
    viewText=`${sceneOrientationDescription(root.production,sceneOrientation,context.location)}\n${viewText!}`;
  }
  if(root.kind==='voice')fail('UNSUPPORTED_MODE','voice audition belongs to the voice phase');
  const rootLock=command.target.kind==='view'?head.locks.find(lock=>lock.target===root.id&&(lock.fields.length===0||lock.fields.includes('asset'))):undefined;
  if(command.target.kind==='view'&&!rootLock)fail('CONFLICT','derived view requires a native lock covering the complete root asset');
  if(rootLock)readSet.set(rootLock.id,{id:rootLock.id,version:rootLock.version});
  let appearance:AnchorCastingAppearance|undefined;
  if(command.appearance){
    if(command.target.kind!=='view'||root.kind!=='character'||!rootLock||!command.useRootImage)fail('INVALID_INPUT','appearance variation requires a locked character root and derived-view target');
    const original=head.appearances.find(row=>row.id===command.appearance!.id),character=original&&head.characters.find(row=>row.id===original.character_id);
    if(!original||original.version!==command.appearance.version||!character)fail('STALE_SOURCE','exact adopted appearance and character');
    appearance=parsed(AnchorCastingAppearanceSchema,{id:original.id,version:original.version,character:{id:character.id,version:character.version,label:character.name},label:original.label,description:original.description,sceneIds:[...original.scene_ids]},ANCHOR_CASTING_PLAN_BYTES,'complete adopted appearance and applicability');
    readSet.set(original.id,{id:original.id,version:original.version});readSet.set(character.id,{id:character.id,version:character.version});
  }
  const references:AnchorCastingPreparation['references']=[];
  const addImage=(source:typeof root,slot:string|null)=>{
    if(!slot||!source.asset)fail('PROFILE_MISMATCH','selected root/style image requires an installed slot and declared asset');
    const inherited=(command.retainedSources??[]).some(value=>value.pin.collection==='anchors'&&value.pin.id===source.id&&value.pin.version===source.version);
    const asset=sources.asset(source.asset,inherited,'image');
    if(!asset||asset.status!=='ready')fail('INVALID_GRAPH','declared reference image');
    const extension=new Map([['image/png','png'],['image/jpeg','jpg'],['image/webp','webp']]).get(asset.file.mime_type);
    if(!extension)fail('UNSUPPORTED_MODE','reference MIME requires an explicit image transfer adapter');
    references.push({asset:source.asset,slot,rank:references.length,plannedInputName:`camery-${source.asset.sha256}.${extension}`,transferState:'required_before_submit'});
  };
  if(command.useRootImage)addImage(root,profile.referenceSlots.root);
  let styleText:string|undefined;
  if(command.style){
    const style=sources.root(command.style.root);if(style.kind!=='style')fail('INVALID_INPUT','style source must be a native style anchor');
    styleText=anchorProductionDescription(style);if(command.style.useImage)addImage(style,profile.referenceSlots.style);
  }
  sources.assertUsed();
  if(new Set(references.map(value=>value.slot)).size!==references.length)fail('PROFILE_MISMATCH','root and style images require distinct slots');
  const sections:Partial<Record<'identity'|'appearance'|'anchorLighting'|'camera'|'style'|'instructions',string>>={identity:`${root.kind}: ${root.label}`,appearance:anchorProductionDescription(root),anchorLighting:NEUTRAL_LIGHTING};
  if(appearance){sections.identity+=`\n正式角色：${appearance.character.label}`;sections.appearance=`固定角色根图对应的身份与外观基线：\n${root.description}\n本次正式造型：${appearance.label}\n${appearance.description}\n保持根图角色身份，仅改变本次正式造型明确描述的服化与状态。`;}
  if(viewText!==undefined)sections.camera=viewText;if(styleText!==undefined)sections.style=styleText;if(command.notes.trim())sections.instructions=command.notes;
  const recipe=mode.compiler.anchor;
  if(!recipe||Object.keys(sections).some(key=>!recipe.sections.includes(key as keyof typeof sections)))fail('UNSUPPORTED_MODE','anchor recipe cannot silently drop supplied prompt sections');
  const prompt=input.modes.compile(command.mode,{layer:'anchor',sections,references:references.map(ref=>({id:ref.asset.assetId,slot:ref.slot,rank:ref.rank})),resolution:command.resolution,aspectRatio:command.aspectRatio});

  const occupied=new Set<string>([head.package_id,head.project.id]);
  const collect=(value:unknown):void=>{
    if(Array.isArray(value)){for(const row of value)collect(row);return;}
    if(value&&typeof value==='object')for(const [key,child] of Object.entries(value)){if(['id','op_id','lock_id'].includes(key)&&typeof child==='string')occupied.add(child);else collect(child);}
  };
  collect(head);
  for(const row of stored.state.revisions){occupied.add(row.object_id);collect(row.value);}
  for(const change of stored.state.changes){occupied.add(change.request.id);for(const id of change.generated_ids)occupied.add(id);collect(change.request);}
  for(const id of [command.preparationId,...command.candidateIds])if(occupied.has(id))fail('CONFLICT','casting intent identity collides with current, historical or candidate native objects');
  // Exact parameter coverage prevents silently ignoring a requested reference or carrying stale template defaults.
  const dynamicNames=Object.values(profile.parameters),referenceEntries=Object.entries(profile.referenceParameters);
  if(referenceEntries.length!==references.length||referenceEntries.some(([slot])=>!references.some(ref=>ref.slot===slot)))fail('PROFILE_MISMATCH','selected image slots and workflow reference parameters');
  const names=[...Object.keys(profile.staticParameters),...dynamicNames,...referenceEntries.map(([,parameter])=>parameter)];
  const mapped=new Set(profile.mappings.map(mapping=>mapping.parameter));
  if(new Set(names).size!==names.length||names.length!==mapped.size||names.some(name=>!mapped.has(name)))fail('PROFILE_MISMATCH','exact nonoverlapping static and dynamic workflow parameters');
  const template=new ComfyWorkflowTemplate({workflow:profile.workflow as JsonObject,mappings:profile.mappings});
  const commandDigest=fingerprint(command,ANCHOR_CASTING_COMMAND_BYTES),packageDigest=fingerprint(head,HOST_BYTES),workflowDigest=fingerprint(profile.workflow,PROFILE_BYTES);
  const source={nativeTenantId:target.tenantId,projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion,packageDigest,root:{id:root.id,version:root.version},target:command.target,rootLock:rootLock?{id:rootLock.id,version:rootLock.version}:null,readSet:[...readSet.values()].toSorted((a,b)=>a.id.localeCompare(b.id)),retainedSources:command.retainedSources??[],...(appearance?{appearance}:{})};
  const executionCandidates=command.candidateIds.map((id,index)=>{
    const seed=command.seeds[index]!;
    const parameters:JsonObject={...profile.staticParameters,[profile.parameters.prompt]:prompt.text,[profile.parameters.seed]:seed,[profile.parameters.width]:command.resolution.width,[profile.parameters.height]:command.resolution.height};
    for(const ref of references)parameters[profile.referenceParameters[ref.slot]!]=ref.plannedInputName;
    const compiledWorkflowDigest=fingerprint(template.compile(parameters),PROFILE_BYTES);
    const callKey=`${command.preparationId}-candidate-${index}`;
    const requestDigest=castingCandidateRequestDigest({scope,source,commandDigest,candidate:{id,index,seed,callKey,expectedImages:1},mode:command.mode,connectionId:profile.connectionId,compiledWorkflowDigest,references});
    return {id,index,seed,callKey,requestDigest,expectedImages:1 as const,parameters,compiledWorkflowDigest};
  });
  const cost=estimateAnchorCastingCost(mode,command.candidateIds.length),blockers:string[]=[];
  if(cost.status==='unknown')blockers.push('COST_UNKNOWN');
  else if(cost.currency!==command.budgetCap.currency)blockers.push('BUDGET_CURRENCY_MISMATCH');
  else if(BigInt(cost.totalMicros!)>BigInt(command.budgetCap.maximumMicros))blockers.push('BUDGET_CAP_EXCEEDED');
  if(mode.capabilities.maxConcurrency.value===null||mode.capabilities.maxConcurrency.verification==='unverified')blockers.push('CONCURRENCY_UNKNOWN');
  if(references.length)blockers.push('REFERENCE_TRANSFER_REQUIRED');
  const publicValue={contractVersion:1 as const,preparationId:command.preparationId,commandDigest,...scope,source,
    profile:{id:profile.id,connectionId:profile.connectionId,mode:command.mode,workflowDigest,compilerVersion:'camery.anchor-casting/1' as const},
    prompt:{layer:'anchor' as const,text:prompt.text,neutralLighting:NEUTRAL_LIGHTING,warnings:prompt.warnings},resolution:command.resolution,aspectRatio:command.aspectRatio,references,
    candidates:executionCandidates.map(({parameters:_parameters,compiledWorkflowDigest:_workflow,...candidate})=>candidate),cost,budgetCap:command.budgetCap,blockers,
    status:'prepared_only' as const,queueState:'not_enqueued' as const,budgetState:'not_reserved' as const,mediaState:'not_generated' as const};
  const preparation=parsed(AnchorCastingPreparationSchema,{...publicValue,digest:fingerprint(publicValue,ANCHOR_CASTING_PLAN_BYTES)},ANCHOR_CASTING_PLAN_BYTES,'complete casting preparation');
  const execution=capture({command,profile,profileDigest:fingerprint(profile,PROFILE_BYTES),candidates:executionCandidates},EXECUTION_BYTES,'private casting execution input');
  return freeze({preparation,execution});
}
