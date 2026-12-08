import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {z} from 'zod';
import {AccessError,authorize,parseIdentity,permissionsFor} from '@camery/access';
import type {Permission} from '@camery/access';
import {StableId,EditableCollection} from '@camery/ir';
import type {StoryboardPackage} from '@camery/ir';
import {WorkbenchExpectationSchema,WorkbenchSelectionSchema} from '@camery/ir/workbench';
import {CandidateReceiptQuerySchema} from '@camery/ir/candidate-receipts';
import {SharedCandidateHandoffSchema} from '@camery/ir/shared-candidate-decisions';
import {SharedCandidateSelectorSchema,SharedCandidateCatalogQuerySchema,SharedCandidateCatalogPageSchema,SharedCandidateDetailSchema,SharedCandidateEvidenceQuerySchema,SharedCandidateEvidencePageSchema,SharedCandidateCompareQuerySchema,SharedCandidateComparePageSchema,SharedCandidateValueQuerySchema,SharedCandidateAdoptCommandSchema,SharedCandidateRejectCommandSchema,SharedCandidateSummarySchema} from '@camery/ir/shared-candidates';
import type {SharedCandidateSummary,SharedCandidateCompareSelector,SharedCandidateAtomicScope} from '@camery/ir/shared-candidates';
import {compareVersionSnapshotPage,VersioningError} from '@camery/versioning';
import {VersionPersistenceError} from '@camery/versioning/node';
import {OutlineError} from '@camery/script/outline/contracts';
import {ScreenplayError} from '@camery/script/screenplay';
import {ProjectIdentityError,ProjectIdentityScopeSchema} from './contracts.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand} from './project-command-data.js';
import {resolveProjectAuthority} from './authority.js';
import {candidateAcknowledgement,candidateReceiptPage} from './candidate-action-projection.js';
import {encodeReadCursor,decodeReadCursor} from './read-cursor.js';
import {SharedCandidateSources} from './shared-candidate-source.js';
import type {SharedCandidateReadContext,SharedCandidateFrame} from './shared-candidate-source.js';
import type {SharedCandidateOptions} from './shared-candidate-options.js';
import type {SharedCandidatePreview,SharedCandidatePreviewInput} from './shared-candidate-preview.js';
import {fitSharedRows,projectSharedDifference,sharedValuePage} from './shared-candidate-values.js';

interface Context{subject:unknown;projectId:string}
interface Address extends Context{candidateId:string;sourceKind:SharedCandidateSummary['source']['kind']}
const capture=<S extends z.ZodType>(schema:S,value:unknown)=>captureProjectCommand(schema,value,'shared candidate command',16384);
const stable=StableId.refine(value=>value.length===26),ordinary=ProjectIdentityScopeSchema.shape.projectId;
const position=z.strictObject({collection:z.string().min(1).max(64),id:stable}),offset=z.strictObject({offset:z.number().int().positive().max(131072)});
const collections=new Set<string>([...EditableCollection.options,'locks']);
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function failed(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','shared candidate '+operation);}
function safe<A extends unknown[],R>(operation:string,action:(...args:A)=>Promise<R>){return async(...args:A)=>{try{return await action(...args);}catch(error){let known=false;try{known=error instanceof AccessError||error instanceof ProjectIdentityError||error instanceof ProjectApplicationError||error instanceof VersioningError||error instanceof VersionPersistenceError||error instanceof OutlineError||error instanceof ScreenplayError;}catch{/* Opaque dependency exceptions never become public diagnostics. */}if(known)throw error;throw new ProjectApplicationError('STORAGE_FAILED',operation);}};}
function record(head:StoryboardPackage,collection:string,id:string):Record<string,unknown>|null{
  if(collection==='projects')return head.project.id===id?head.project:null;
  if(collection==='package_metadata')return head.package_id===id?Object.fromEntries(Object.entries(head).filter(([field])=>field!=='revision'&&field!=='project'&&!collections.has(field))):null;
  if(!collections.has(collection))return null;const values=(head as unknown as Record<string,unknown>)[collection];if(!Array.isArray(values))return null;
  for(const value of values)if(value&&typeof value==='object'&&!Array.isArray(value)&&'id' in value&&value.id===id)return value as Record<string,unknown>;return null;
}

/** Internal v2 consumer. Source ownership selects the existing authority; no action is rewritten as an unmanaged/manual command. */
export class SharedCandidateApplication{
  private readonly options:SharedCandidateOptions;private readonly sources:SharedCandidateSources;
  constructor(options:SharedCandidateOptions){this.options=Object.freeze({...options});this.sources=new SharedCandidateSources(this.options);this.list=safe('shared candidate list',this.list.bind(this));this.candidate=safe('shared candidate detail',this.candidate.bind(this));this.evidence=safe('shared candidate evidence',this.evidence.bind(this));this.compare=safe('shared candidate comparison',this.compare.bind(this));this.value=safe('shared candidate value',this.value.bind(this));this.adoptCandidate=safe('shared candidate adoption',this.adoptCandidate.bind(this));this.rejectCandidate=safe('shared candidate rejection',this.rejectCandidate.bind(this));this.receiptMessages=safe('shared candidate receipt',this.receiptMessages.bind(this));this.previewSelection=safe('shared selection preview',this.previewSelection.bind(this));this.prepareSelection=safe('shared selection preparation',this.prepareSelection.bind(this));}
  private async context(input:Context,permission:Permission='project:read',expected?:{expectedSnapshotRevision:number;expectedWriteVersion:number}):Promise<SharedCandidateReadContext>{
    const subject=parseIdentity(input.subject),projectId=capture(ordinary,input.projectId);authorize(subject,this.options.tenantId,projectId,permission);
    let target,principalId:string|null=null;const scope={tenantId:subject.tenantId,projectId};
    if(permission!=='project:read'){const bound=await resolveProjectAuthority({identities:this.options.identities,subject,projectId,permission});target=bound.versionKey;principalId=bound.principal.id;if(!isDeepStrictEqual(bound.scope,scope))failed('ordinary command scope');}
    else{const mapped=await this.options.identities.resolveProject(scope);if(mapped.tenantId!==scope.tenantId||mapped.projectId!==scope.projectId)failed('project mapping');target=mapped.versionKey;if(permissionsFor(subject,this.options.tenantId,projectId).includes('candidate:review'))try{const mappedActor=await this.options.identities.resolvePrincipal({tenantId:subject.tenantId,kind:'user',key:subject.userId});if(mappedActor.tenantId!==subject.tenantId||mappedActor.kind!=='user'||mappedActor.key!==subject.userId||mappedActor.principal.kind!=='user'||!stable.safeParse(mappedActor.principal.id).success)failed('human mapping');principalId=mappedActor.principal.id;}catch(error){if(!(error instanceof ProjectIdentityError&&error.code==='PRINCIPAL_BINDING_MISSING'))throw error;}}
    if(!stable.safeParse(target.tenantId).success||!stable.safeParse(target.projectId).success)failed('native target');const stored=await this.options.versions.read(target);if(!stored)throw new ProjectApplicationError('NOT_FOUND','shared native project');if(stored.state.head.project.id!==target.projectId||!stable.safeParse(stored.state.head.package_id).success)failed('native project');
    if(expected&&stored.state.head.revision.number!==expected.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','shared candidate current head');if(expected&&stored.writeVersion!==expected.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','shared candidate current head');return {subject,projectId,scope,target,stored,principalId};
  }
  private catalogInput(context:SharedCandidateReadContext){return {scope:context.scope,target:context.target,subjectId:context.subject.userId,enabledSources:this.sources.enabled(),expectedSnapshotRevision:context.stored.state.head.revision.number,expectedWriteVersion:context.stored.writeVersion};}
  private async header(context:SharedCandidateReadContext,candidateId:string,sourceKind?:Address['sourceKind']){
    const value=await this.options.catalog.find({...this.catalogInput(context),candidateId});if(!value)throw new ProjectApplicationError('NOT_FOUND','shared candidate owner');let header:SharedCandidateSummary;
    try{header=captureProjectCommand(SharedCandidateSummarySchema,value,'shared stored owner',16384);}catch{failed('stored owner shape');}
    if(header.projectKey!==context.projectId||header.candidateId!==candidateId)failed('stored owner address');if(sourceKind!==undefined&&header.source.kind!==sourceKind)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','shared candidate source address');return (await this.sources.agentHeaders(context,[header]))[0]!;
  }
  private address(input:Address){return capture(SharedCandidateSelectorSchema,{candidateId:input.candidateId,sourceKind:input.sourceKind});}
  private view(context:SharedCandidateReadContext){return {projectKey:context.projectId,projectId:context.target.projectId,snapshotRevision:context.stored.state.head.revision.number,writeVersion:context.stored.writeVersion};}
  private frameProof(frame:SharedCandidateFrame){return digest({...(frame.retainedSources!==undefined?{retainedSources:frame.retainedSources}:{}),...(frame.indivisible===true?{indivisible:true}:{}),summary:frame.summary,request:frame.request,base:frame.base,preview:frame.preview,issues:frame.issues,warnings:frame.warnings,preparation:frame.preparation,canAdopt:frame.canAdopt,canReject:frame.canReject,blockingReasons:frame.blockingReasons});}
  private authority(context:SharedCandidateReadContext){return {subjectId:context.subject.userId,scope:context.scope,target:context.target,enabledSources:this.sources.enabled(),...this.view(context)};}
  /** Trusted internal consumer only: resolve the real owner and preview, preserving existing read authority and source guards. */
  readForTrendReview=safe('shared candidate native preview',async(input:SharedCandidatePreviewInput):Promise<SharedCandidatePreview>=>{
    const address=this.address(input),expected=input.command===undefined?undefined:capture(WorkbenchExpectationSchema,input.command),context=await this.context(input,'project:read',expected),frame=await this.sources.read(context,await this.header(context,address.candidateId,address.sourceKind));
    if(!frame.summary.managed||address.sourceKind==='unmanaged')throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review requires a registered candidate owner');
    if(!frame.preview||frame.summary.status!=='candidate')throw new ProjectApplicationError('CONFLICT','trend review requires an active native preview');
    if(frame.sourceState!=='current'&&frame.sourceState!=='stale')throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review source is not available');
    return {scope:{...context.scope},subjectId:context.subject.userId,target:{...context.target},head:structuredClone(frame.preview),binding:{candidateId:address.candidateId,sourceKind:frame.summary.source.kind,sourceState:frame.sourceState,status:'candidate',managed:true,baseRevision:frame.base.revision.number,currentSnapshotRevision:context.stored.state.head.revision.number,currentWriteVersion:context.stored.writeVersion,previewRevision:frame.preview.revision.number,proof:this.frameProof(frame)},blockingReasons:[...frame.blockingReasons]};
  });
  async list(input:Context&{command:unknown}){const query=capture(SharedCandidateCatalogQuerySchema,input.command),context=await this.context(input,'project:read',query),page=await this.options.catalog.list({...this.catalogInput(context),...query});if(page.projectKey!==context.projectId||page.projectId!==context.target.projectId||page.snapshotRevision!==context.stored.state.head.revision.number||page.writeVersion!==context.stored.writeVersion||page.items.some(row=>row.projectKey!==context.projectId))failed('catalog response scope');const enabled=this.sources.enabled(),headers=await this.sources.agentHeaders(context,page.items);return captureProjectCommand(SharedCandidateCatalogPageSchema,{...page,items:headers.map(row=>({...row,source:{...row.source,state:enabled.includes(row.source.kind)?'unchecked':'unavailable'}}))},'shared candidate catalog response',982784);}
  async candidate(input:Address&{command:unknown}){
    const address=this.address(input),query=capture(WorkbenchExpectationSchema,input.command),context=await this.context(input,'project:read',query),frame=await this.sources.read(context,await this.header(context,address.candidateId,address.sourceKind));let differences:number|null=null;const reasons=[...frame.blockingReasons];
    if(frame.preview)try{differences=compareVersionSnapshotPage(frame.base,frame.preview,{limit:1}).total;}catch(error){if(error instanceof VersioningError&&error.code==='COMPARE_SCHEMA')reasons.push('COMPARISON_SCHEMA_UNSUPPORTED');else throw error;}
    return captureProjectCommand(SharedCandidateDetailSchema,{...frame.summary,...this.view(context),...(frame.retainedSources!==undefined?{retainedSources:frame.retainedSources}:{}),baseWriteVersion:frame.baseWriteVersion,operationCount:frame.request?.ops.length??0,counts:{operations:frame.request?.ops.length??0,differences,issues:frame.issues.length,warnings:frame.warnings.length},canAdopt:frame.canAdopt&&differences!==null,canReject:frame.canReject,blockingReasons:[...new Set(reasons)],preparation:frame.preparation&&frame.summary.applicationId?candidateAcknowledgement(context.projectId,address.candidateId,'preparation',frame.summary.applicationId,frame.preparation,frame.summary.source.kind==='screenplay'?'screenplay':frame.summary.source.kind==='outline'?'outline':'workbench'):null},'shared candidate detail response',982784);
  }
  private async pair(context:SharedCandidateReadContext,left:SharedCandidateCompareSelector,right:SharedCandidateCompareSelector){
    const cache=new Map<string,Promise<SharedCandidateFrame>>(),side=async(selector:SharedCandidateCompareSelector)=>{if(selector.kind==='head')return {head:context.stored.state.head,proof:digest(context.stored.state.head)};let found=cache.get(selector.candidateId);if(!found){found=this.header(context,selector.candidateId).then(header=>this.sources.read(context,header));cache.set(selector.candidateId,found);}const frame=await found,head=selector.kind==='base'?frame.base:frame.preview;if(!head)throw new ProjectApplicationError('CONFLICT','shared candidate preview unavailable');return {head,proof:this.frameProof(frame)};};
    const before=await side(left),after=await side(right);return {before:before.head,after:after.head,proof:{...this.authority(context),left,right,leftProof:before.proof,rightProof:after.proof}};
  }
  private differencePage<S extends z.ZodType>(input:{before:StoryboardPackage;after:StoryboardPackage;proof:unknown;cursor?:string|undefined;limit?:number|undefined},build:(items:ReturnType<typeof projectSharedDifference>[],total:number,nextCursor:string|null)=>unknown,schema:S){
    const after=input.cursor?decodeReadCursor(input.proof,input.cursor,position):undefined,page=compareVersionSnapshotPage(input.before,input.after,{...(after?{after}:{}),limit:input.limit??20}),items=page.differences.map(projectSharedDifference);
    return fitSharedRows(schema,items,selected=>{const last=selected.at(-1),more=selected.length<items.length||page.next!==null,next=more&&last?encodeReadCursor(input.proof,{collection:last.collection,id:last.id}):null;return build(selected,page.total,next);});
  }
  async compare(input:Context&{command:unknown}){const query=capture(SharedCandidateCompareQuerySchema,input.command),context=await this.context(input,'project:read',query),pair=await this.pair(context,query.left,query.right);return this.differencePage({...pair,...query},(items,total,nextCursor)=>({contractVersion:2,...this.view(context),left:query.left,right:query.right,total,items,nextCursor}),SharedCandidateComparePageSchema);}
  async value(input:Context&{command:unknown}){
    const query=capture(SharedCandidateValueQuerySchema,input.command),context=await this.context(input,'project:read',query),pair=await this.pair(context,query.left,query.right);compareVersionSnapshotPage(pair.before,pair.after,{limit:1});
    const before=record(pair.before,query.collection,query.id),after=record(pair.after,query.collection,query.id);if(isDeepStrictEqual(before,after))throw new ProjectApplicationError('NOT_FOUND','shared candidate changed value');const value=query.side==='before'?before:after;if(!value)throw new ProjectApplicationError('NOT_FOUND','shared candidate value side');return sharedValuePage({context:this.view(context),authority:pair.proof,query,value});
  }
  async evidence(input:Address&{command:unknown}){
    const address=this.address(input),query=capture(SharedCandidateEvidenceQuerySchema,input.command),context=await this.context(input,'project:read',query),frame=await this.sources.read(context,await this.header(context,address.candidateId,address.sourceKind)),binding={kind:'shared-candidate-evidence',...this.authority(context),...address,section:query.section,proof:this.frameProof(frame)},build=(items:unknown[],total:number,nextCursor:string|null)=>({contractVersion:2,...this.view(context),...address,section:query.section,total,items,nextCursor});
    if(query.section==='differences'){if(!frame.preview)throw new ProjectApplicationError('CONFLICT','shared candidate preview unavailable');return this.differencePage({before:frame.base,after:frame.preview,proof:binding,...query},build,SharedCandidateEvidencePageSchema);}
    const eligible=permissionsFor(context.subject,this.options.tenantId,context.projectId).includes('candidate:write')&&['manual','development'].includes(frame.summary.source.kind)&&frame.native?.status==='candidate'&&!frame.derivation&&!frame.indivisible&&frame.sourceState==='current'&&!frame.blockingReasons.includes('READ_DEPENDENCY_CHANGED');
    const rows:unknown[]=query.section==='operations'?(frame.request?.ops??[]).map(op=>({operationId:op.op_id,kind:op.op,collection:'collection' in op?op.collection:null,target:'target' in op?op.target:op.op==='add'&&stable.safeParse(op.value['id']).success?op.value['id'] as string:null,selectable:eligible&&['add','update','replace','remove','move'].includes(op.op)})):frame[query.section];
    const start=query.cursor?decodeReadCursor(binding,query.cursor,offset).offset:0;if(start>=rows.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','shared evidence cursor offset');const selected=rows.slice(start,start+(query.limit??20));return fitSharedRows(SharedCandidateEvidencePageSchema,selected,items=>build(items,rows.length,start+items.length<rows.length?encodeReadCursor(binding,{offset:start+items.length}):null));
  }
  private atomic(context:SharedCandidateReadContext,header:SharedCandidateSummary):SharedCandidateAtomicScope{
    if(header.source.kind==='unmanaged'||!header.managed)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','unmanaged shared decision');
    if(header.source.kind==='screenplay'){if(!this.options.screenplay)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay source capability');const native=context.stored.state.changes.find(change=>change.request.id===header.candidateId);if(!native)throw new ProjectApplicationError('CONFLICT','screenplay preparation incomplete');const episodes=new Set(native.request.ops.flatMap(op=>op.op==='add'&&op.collection==='scenes'&&stable.safeParse(op.value['episode_id']).success?[op.value['episode_id'] as string]:[]));if(episodes.size!==1)failed('screenplay complete episode');const expected={unit:'episode' as const,scope:{kind:'episode' as const,id:[...episodes][0]!}};if(!isDeepStrictEqual(header.atomicScope,expected))failed('screenplay atomic scope');return expected;}
    if(header.source.kind==='outline'&&!this.options.outline)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','outline source capability');const expected={unit:header.source.kind==='outline'?'project' as const:'change' as const,scope:{kind:'project' as const,id:context.target.projectId}};if(!isDeepStrictEqual(header.atomicScope,expected))failed('native atomic scope');return expected;
  }
  async adoptCandidate(input:Address&{requestId:string;command:unknown}){return this.decide(input,'adopt');}
  async rejectCandidate(input:Address&{requestId:string;command:unknown}){return this.decide(input,'reject');}
  private async decide(input:Address&{requestId:string;command:unknown},action:'adopt'|'reject'){
    const address=this.address(input),requestId=capture(ordinary,input.requestId),command=action==='adopt'?capture(SharedCandidateAdoptCommandSchema,input.command):capture(SharedCandidateRejectCommandSchema,input.command);
    // Routing uses the current owner; original command CAS belongs to its own host's immutable ACK recovery protocol.
    const context=await this.context(input,'candidate:review'),header=await this.header(context,address.candidateId,address.sourceKind),atomic=this.atomic(context,header);if(!isDeepStrictEqual(command.scope,atomic))throw new ProjectApplicationError('CONFLICT','shared candidate atomic unit');
    const body={expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,...('reason' in command?{reason:command.reason}:{})},target={subject:context.subject,projectId:context.projectId,candidateId:address.candidateId,requestId};
    if(header.source.kind==='outline')return action==='adopt'?this.options.outline!.adoptCandidate({...target,command:body}):this.options.outline!.rejectCandidate({...target,command:body});
    if(header.source.kind==='screenplay')return action==='adopt'?this.options.screenplay!.adoptCandidate({...target,command:body}):this.options.screenplay!.rejectCandidate({...target,command:body});
    const receipt=await(action==='adopt'?this.options.workbench.adoptCandidate({...target,command:{...body,scope:atomic.scope}}):this.options.workbench.rejectCandidate({...target,command:{...body,scope:atomic.scope}}));return candidateAcknowledgement(context.projectId,address.candidateId,'decision',requestId,receipt,'workbench');
  }
  async receiptMessages(input:Address&{command:unknown}){
    const address=this.address(input),query=capture(CandidateReceiptQuerySchema,input.command),context=await this.context(input),header=await this.header(context,address.candidateId,address.sourceKind),target={subject:context.subject,projectId:context.projectId,candidateId:address.candidateId,command:query};
    if(header.source.kind==='outline'){if(!this.options.outline)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','outline receipt capability');return this.options.outline.receiptMessages(target);}if(header.source.kind==='screenplay'){if(!this.options.screenplay)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay receipt capability');return this.options.screenplay.receiptMessages(target);}if(header.source.kind==='unmanaged')throw new ProjectApplicationError('SOURCE_POLICY_MISSING','unmanaged receipt');
    const bundle=await this.options.workbench.readBundle(target);if(!bundle.intent||!isDeepStrictEqual(bundle.target,context.target))failed('receipt source');let receipt;
    if(query.kind==='preparation'){if(query.requestId!==bundle.intent.applicationId)throw new ProjectApplicationError('INVALID_INPUT','shared preparation receipt address');receipt=bundle.preparation;}
    else{const key={scope:context.scope,actorKind:'user' as const,actorKey:context.subject.userId,requestId:query.requestId},intent=await this.options.workbenchReceipts.findDecision(key);if(!intent||intent.changeId!==address.candidateId)throw new ProjectApplicationError('NOT_FOUND','shared decision receipt');receipt=await this.options.workbenchReceipts.readDecisionReceipt(key);}
    if(!receipt)throw new ProjectApplicationError('NOT_FOUND','shared action receipt');return candidateReceiptPage({source:'workbench',subjectId:context.subject.userId,intent:{scope:context.scope,target:context.target,changeId:address.candidateId},receipt,query});
  }
  /** An adopted script and an adopted ledger are separate proofs; never infer one from a decision receipt. */
  handoff=safe('shared screenplay handoff',async(input:Address&{command:unknown})=>{
    const address=this.address(input),query=capture(WorkbenchExpectationSchema,input.command),context=await this.context(input,'project:read',query),header=await this.header(context,address.candidateId,address.sourceKind);
    if(header.source.kind!=='screenplay'||!this.options.screenplay)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay handoff capability');
    if(header.status!=='adopted')throw new ProjectApplicationError('CONFLICT','screenplay adoption required');
    const atomic=this.atomic(context,header),handoff=await this.options.screenplay.handoff({subject:context.subject,projectId:context.projectId,candidateId:address.candidateId});
    if(handoff.projectKey!==context.projectId||handoff.candidateId!==address.candidateId||handoff.episodeId!==atomic.scope.id)failed('screenplay handoff source');
    await this.context(input,'project:read',query);
    return captureProjectCommand(SharedCandidateHandoffSchema,{contractVersion:2,...this.view(context),...address,handoff},'shared screenplay handoff response',982784);
  });
  private async selection(input:Address&{command:unknown},preview:boolean){const address=this.address(input),command=capture(WorkbenchSelectionSchema,input.command),context=await this.context(input,'candidate:write'),header=await this.header(context,address.candidateId,address.sourceKind);if(!['manual','development'].includes(header.source.kind))throw new ProjectApplicationError('SOURCE_POLICY_MISSING','shared partial source');const selected={subject:context.subject,projectId:context.projectId,candidateId:address.candidateId,command};return preview?this.options.workbench.previewSelection(selected):this.options.workbench.prepareSelection(selected);}
  async previewSelection(input:Address&{command:unknown}){return this.selection(input,true);}
  async prepareSelection(input:Address&{command:unknown}){return this.selection(input,false);}
}
