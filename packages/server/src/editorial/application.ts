import {authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {EditorialRunQuerySchema,EditorialHeaderSchema,EditorialPageQuerySchema,EditorialPageSchema,EditorialValueQuerySchema,EditorialValuePageSchema,EditorialFindingSourceQuerySchema,EditorialFindingSourcePageSchema} from '@camery/ir/editorial-review';
import type {EditorialHeader,EditorialPageQuery,EditorialValueQuery} from '@camery/ir/editorial-review';
import type {ComplianceHost} from '@camery/compliance/node';
import type {QualityHost} from '@camery/script/quality/node';
import {QualityFindingSchema} from '@camery/script/quality/contracts';
import {EditorialWaiverContextQuerySchema,EditorialWaiverContextSchema,EditorialWaiveCommandSchema,EditorialWaiveReceiptSchema} from '@camery/ir/editorial-waiver';
import type {EditorialWaiverContext} from '@camery/ir/editorial-waiver';
import {EditorialResolutionQuerySchema,EditorialResolutionContextSchema,EditorialResolveCommandSchema,EditorialResolveReceiptSchema} from '@camery/ir/editorial-resolution';
import type {EditorialResolutionContext} from '@camery/ir/editorial-resolution';
import {validateQualityReview} from '@camery/script/quality';
import type {QualityReview} from '@camery/script/quality';
import {EditorialComplianceQuerySchema,EditorialComplianceContextSchema,EditorialComplianceCommandSchema,EditorialComplianceReceiptSchema,EditorialComplianceStoredReviewSchema,EDITORIAL_COMPLIANCE_COMMAND_BYTES} from '@camery/ir/editorial-compliance';
import type {EditorialComplianceContext,EditorialComplianceCommand} from '@camery/ir/editorial-compliance';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {editorialBytes,editorialRow} from './records.js';
import type {EditorialOptions} from './options.js';
import {EditorialRunCatalogQuerySchema,EditorialRunCatalogPageSchema} from '@camery/ir/editorial-review';
import {EditorialCatalogSliceSchema} from './run-catalog.js';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {EditorialQualityConsumptionQuerySchema,EditorialQualityConsumptionProofSchema,EditorialQualityConsumptionSchema} from '@camery/ir/editorial-review';
import {editorialSourceOrigin} from './source-origin.js';
import {findingSourceText,splitsFindingSourcePair} from './finding-source.js';
import {EditorialComplianceRecordQuerySchema,EditorialComplianceRecordSchema,EditorialComplianceReviewFindingQuerySchema,EditorialComplianceReviewFindingSchema} from '@camery/ir/editorial-compliance-record';
import {complianceRecordContext} from './compliance-record.js';
import {EditorialNativeConsumptionQuerySchema,EditorialNativeConsumptionSchema} from '@camery/ir/editorial-native-consumption';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {EditorialComplianceCoverageQuerySchema,EditorialComplianceCoveragePageSchema,type EditorialComplianceCoverageItem} from '@camery/ir/editorial-compliance-coverage';
import {complianceCoverageReview} from './compliance-coverage.js';
import {EditorialNativeComplianceCoverageQuerySchema,EditorialNativeComplianceCoveragePageSchema} from '@camery/ir/editorial-compliance-coverage';
import {EditorialNativeQualitySourceApplication} from './native-quality-source-application.js';

interface Context{subject:unknown;projectId:string}
const phases=['story','continuity','production'] as const;
const complianceSections=['policy','literal_findings','segments','manifest','assessments','raw_outputs','findings','model_receipts','human_reviews'] as const;
const qualitySections=['policy','structural','configured','unknown_roles','scores','controls','waivers','stages','manifest','units','common','topics','assessments','raw_outputs','findings','model_receipts'] as const;
const capture=<S extends z.ZodType>(schema:S,value:unknown)=>captureProjectCommand(schema,value,'editorial read command',32768);
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
function fail(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','editorial '+operation);}
function invalid(operation:string):never{throw new ProjectApplicationError('INVALID_INPUT','editorial '+operation);}
function hash(value:unknown){return projectCommandDigest(value,67108864,'editorial read digest');}
function complianceDecisionDigest(decision:Pick<EditorialComplianceCommand,'target'|'resultDigest'|'dispositions'>){return hash({target:decision.target,resultDigest:decision.resultDigest,dispositions:decision.dispositions.toSorted((left,right)=>left.findingId<right.findingId?-1:left.findingId>right.findingId?1:0)});}

/** Replayed reports and explicit human review writes; never schedules models or adopts native sources. */
export class EditorialApplication{
  constructor(private readonly options:EditorialOptions,private readonly identities?:Pick<ProjectApplicationOptions['identities'],'resolveProject'>){}
  catalogCapabilities(input:Context){const context=this.scope(input),kinds=[...(this.options.compliance?['compliance' as const]:[]),...(this.options.quality?['quality' as const]:[])];return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled:!!this.options.runCatalog&&kinds.length>0,kinds:this.options.runCatalog?kinds:[],readOnly:true as const};}
  async catalog(input:Context&{command:unknown}){
    const context=this.scope(input),query=capture(EditorialRunCatalogQuerySchema,input.command),catalog=this.options.runCatalog;
    if(!catalog||!this.options[query.kind])throw new ProjectApplicationError('SOURCE_POLICY_MISSING','editorial run catalog unavailable');
    const binding={kind:'editorial-run-catalog',...context.scope,reportKind:query.kind,userId:context.subject.userId,sessionId:context.subject.sessionId},cursor=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({afterRunId:IntakeIdSchema})):null;
    const page=captureProjectCommand(EditorialCatalogSliceSchema,await catalog.list({...context.scope,kind:query.kind,...(cursor?{afterRunId:cursor.afterRunId}:{})}),'editorial run catalog slice',32768);
    if(page.items.some((item,index)=>item.runId<=(index===0?cursor?.afterRunId??'':page.items[index-1]!.runId))||page.nextAfterRunId!==null&&(page.items.length!==20||page.nextAfterRunId!==page.items.at(-1)!.runId))fail('run catalog positions');
    return captureProjectCommand(EditorialRunCatalogPageSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,kind:query.kind,items:page.items,nextCursor:page.nextAfterRunId?encodeReadCursor(binding,{afterRunId:page.nextAfterRunId}):null,sourceStatus:'discovery_metadata',readOnly:true},'editorial run catalog response',983040);
  }
  private scope(input:Context,review:false|'quality'|'compliance'=false){
    const subject=parseIdentity(input.subject),projectId=capture(EditorialHeaderSchema.shape.projectKey,input.projectId);authorize(subject,this.options.tenantId,projectId,review?'candidate:review':'project:read');
    const scope={tenantId:this.options.tenantId,projectId},at=this.options.now?.()??new Date().toISOString();
    const host={actor:{kind:'human' as const,id:subject.userId},scope,at,authorize:(request:{action:string;scope:{tenantId:string;projectId:string}})=>(['compliance:read','quality:read','screenplay:read','outline:read'].includes(request.action)||review!==false&&request.action===review+':review')&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};
    return {subject,scope,host};
  }
  capabilities(input:Context){
    const context=this.scope(input),review=permissionsFor(context.subject,this.options.tenantId,context.scope.projectId).includes('candidate:review');
    const canRecordQualityReason=!!this.options.reasonWritingEnabled&&!!this.options.quality?.waive&&review,canResolveQualityCycle=!!this.options.resolutionWritingEnabled&&!!this.options.quality?.readResolution&&!!this.options.quality?.resolveCycle&&review;
    const canReviewCompliance=!!this.options.complianceWritingEnabled&&!!this.options.compliance?.review&&review;
    return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled:!!(this.options.compliance||this.options.quality),readOnly:!canRecordQualityReason&&!canResolveQualityCycle&&!canReviewCompliance,canRecordQualityReason,canResolveQualityCycle,canReviewCompliance,canReadComplianceReviewCoverage:!!this.options.compliance,canReadNativeComplianceReviewCoverage:!!this.identities&&!!this.options.compliance&&!!this.options.screenplayProofs,canReadQualityConsumption:!!this.options.quality?.consumeCurrent,canReadNativeQualityConsumption:!!this.identities&&!!this.options.quality?.consumeCurrent,kinds:[...(this.options.compliance?['compliance' as const]:[]),...(this.options.quality?['quality' as const]:[])]};
  }
  private async load(input:Context,query:{kind:'compliance'|'quality';runId:string}){
    const context=this.scope(input),key={...context.scope,runId:query.runId};
    if(query.kind==='compliance'){
      const store=this.options.compliance;if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','compliance reader unavailable');
      const host=context.host as ComplianceHost,progress=await store.read(key,host),run=progress.run,current=await store.isCurrent(key,host);
      if(run.tenantId!==key.tenantId||run.projectId!==key.projectId||run.runId!==key.runId)fail('compliance scope');
      if(run.source.selection.key.tenantId!==key.tenantId||run.source.selection.key.projectId!==key.projectId)fail('compliance origin scope');
      const reportDigest=hash({kind:query.kind,key,runDigest:run.digest,batches:progress.batches,completion:progress.completion?.digest??null,current});
      const header=captureProjectCommand(EditorialHeaderSchema,{contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,runId:key.runId,kind:query.kind,runDigest:run.digest,reportDigest,status:progress.completion?'complete_advisory_precheck':'collecting_batches',sourceStatus:'historical_integrity',requiresHumanReview:true,mediaQualityVerified:false,legalClearance:false,createdAt:run.createdAt,policy:{id:run.policy.id,revision:run.policy.revision,authority:run.policy.authority},sources:[{cycle:1,kind:'screenplay',objectId:run.source.selection.key.candidateId,digest:run.source.digest,variant:run.source.selection.variant,currentness:current?'current':'changed',...editorialSourceOrigin(run.source.selection,run.source.corpus.episodeId)}],coverage:[{cycle:1,phase:'compliance',expectedBatches:run.manifest.length,recordedBatches:progress.batches.length,complete:progress.completion!==null,issueCount:progress.completion?progress.completion.counts.flagged+progress.completion.counts.uncertain:null}],sections:[...complianceSections],humanReviewDetail:'available'},'editorial header',983040);
      return {kind:'compliance' as const,context,key,host,store,progress,header};
    }
    const store=this.options.quality;if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality reader unavailable');
    const host=context.host as QualityHost,progress=await store.read(key,host);
    if(progress.run.key.tenantId!==key.tenantId||progress.run.key.projectId!==key.projectId||progress.run.key.runId!==key.runId)fail('quality scope');
    const sources:EditorialHeader['sources']=[];
    for(const material of progress.cycles){const current=await store.isCurrent(key,material.record.number,host);sources.push({cycle:material.record.number,kind:material.source.selection.kind,objectId:material.source.objectId,digest:material.source.digest,variant:material.source.selection.variant,currentness:current?'current':'changed'});}
    const waiverSummaries:EditorialHeader['waiverSummaries']=[];
    if(store.readWaivers)for(const material of progress.cycles){
      const page=await store.readWaivers(key,{cycle:material.record.number,expectedStateDigest:progress.state.digest,offset:0,limit:1},host);
      if(page.key.tenantId!==key.tenantId||page.key.projectId!==key.projectId||page.key.runId!==key.runId||page.runDigest!==progress.run.digest||page.sourceDigest!==material.source.digest||page.stateDigest!==progress.state.digest||page.cycle!==material.record.number)fail('quality human reasons summary binding');
      waiverSummaries.push({cycle:page.cycle,sourceDigest:page.sourceDigest,stateDigest:page.stateDigest,digest:page.waiverDigest,total:page.total});
    }
    const reportDigest=hash({kind:query.kind,key,runDigest:progress.run.digest,state:progress.state.digest,sources,cycles:progress.cycles.map(material=>material.record.digest),controls:progress.controls.map(control=>control.digest),waiverSummaries});
    const coverage=progress.cycles.flatMap(material=>phases.map(phase=>{const proof=progress.state.projection.cycles.find(cycle=>cycle.number===material.record.number)?.stages.find(stage=>stage.phase===phase);return {cycle:material.record.number,phase,expectedBatches:material.record.manifests?.[phase].count??0,recordedBatches:proof?.completedBatches??null,complete:!!proof,issueCount:proof?.issueCount??null};}));
    // Keep the original report-digest body unchanged; source.digest already binds the stored selection.
    const originSources=sources.map((source,index)=>{
      const selection=progress.cycles[index]!.source.selection;
      if(selection.key.tenantId!==key.tenantId||selection.key.projectId!==key.projectId)fail('quality origin scope');
      return {...source,...editorialSourceOrigin(selection,source.kind==='screenplay'?source.objectId:undefined)};
    });
    const header=captureProjectCommand(EditorialHeaderSchema,{contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,kind:query.kind,runId:key.runId,runDigest:progress.run.digest,reportDigest,status:progress.state.projection.status,sourceStatus:progress.sourceStatus,requiresHumanReview:true,mediaQualityVerified:false,legalClearance:false,createdAt:progress.run.createdAt,policy:{id:progress.run.policy.id,revision:progress.run.policy.revision,authority:progress.run.policy.guidanceStatus},sources:originSources,coverage,sections:qualitySections.filter(section=>section!=='waivers'||!!store.readWaivers),humanReviewDetail:store.readWaivers?'available':'not_loaded',waiverSummaries},'editorial header',983040);
    return {kind:'quality' as const,context,key,host,store,progress,header};
  }
  private async waiverFrame(input:Context,query:EditorialPageQuery){
    const address=this.address(query),loaded=await this.load(input,query);
    if(loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','editorial report changed');
    if(loaded.kind!=='quality'||query.section!=='waivers'||!loaded.store.readWaivers)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality human reasons unavailable');
    const summary=loaded.header.waiverSummaries.find(item=>item.cycle===query.cycle);if(!summary)invalid('quality human reasons cycle');
    const sliceDigest=hash({reportDigest:loaded.header.reportDigest,address,waiverDigest:summary.digest,total:summary.total}),binding={kind:'editorial-read',tenantId:loaded.key.tenantId,projectId:loaded.key.projectId,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,runId:query.runId,reportKind:query.kind,reportDigest:loaded.header.reportDigest,address,sliceDigest};
    return {loaded,address,rows:[] as readonly unknown[],availability:'ready' as const,sliceDigest,binding,targetResultDigest:null,summary,readWaivers:loaded.store.readWaivers.bind(loaded.store)};
  }
  private async waiverRows(frame:Awaited<ReturnType<EditorialApplication['waiverFrame']>>,offset:number,limit:number){
    const page=await frame.readWaivers(frame.loaded.key,{cycle:frame.summary.cycle,expectedStateDigest:frame.summary.stateDigest,expectedWaiverDigest:frame.summary.digest,offset,limit},frame.loaded.host);
    if(page.key.tenantId!==frame.loaded.key.tenantId||page.key.projectId!==frame.loaded.key.projectId||page.key.runId!==frame.loaded.key.runId||page.runDigest!==frame.loaded.header.runDigest||page.sourceDigest!==frame.summary.sourceDigest||page.cycle!==frame.summary.cycle||page.stateDigest!==frame.summary.stateDigest||page.waiverDigest!==frame.summary.digest||page.total!==frame.summary.total||page.offset!==offset||page.items.length!==Math.min(limit,page.total-offset))fail('quality human reasons page binding');
    return page.items;
  }
  async header(input:Context&{command:unknown}){return (await this.load(input,capture(EditorialRunQuerySchema,input.command))).header;}
  /** This is a fresh read proof; it never persists an approval or replaces native adoption guards. */
  async qualityConsumption(input:Context&{command:unknown}){
    const query=capture(EditorialQualityConsumptionQuerySchema,input.command),loaded=await this.load(input,{kind:'quality',runId:query.runId});
    if(loaded.kind!=='quality'||!loaded.store.consumeCurrent)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality current consumption unavailable');
    if(loaded.header.runDigest!==query.expectedRunDigest||loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','quality consumption report changed');
    if(loaded.progress.state.projection.status!=='reviewed_candidate')throw new ProjectApplicationError('CONFLICT','quality reviewed candidate not available');
    const proof=captureProjectCommand(EditorialQualityConsumptionProofSchema,await loaded.store.consumeCurrent(loaded.key,loaded.host),'quality current consumption proof',32768);
    const {digest,...body}=proof,cycle=loaded.progress.state.projection.cycles.at(-1),source=loaded.header.sources.at(-1);
    if(!cycle||!source||proof.key.tenantId!==loaded.key.tenantId||proof.key.projectId!==loaded.key.projectId||proof.key.runId!==loaded.key.runId||proof.runDigest!==loaded.header.runDigest||proof.stateDigest!==loaded.progress.state.digest||proof.cycle!==cycle.number||source.cycle!==cycle.number||proof.sourceDigest!==cycle.source.digest||proof.sourceDigest!==source.digest||source.currentness!=='current'||proof.waiverDigest!==cycle.resolution?.waiverDigest||proof.stageDigests.some((value,index)=>value!==cycle.stages[index]?.digest)||hash(body)!==digest)fail('quality current consumption binding');
    // A changed reason set can keep state.digest stable; replay the original report window after the shared read.
    const after=await this.load(input,{kind:'quality',runId:query.runId});
    if(after.header.runDigest!==query.expectedRunDigest||after.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','quality consumption report changed during read');
    return captureProjectCommand(EditorialQualityConsumptionSchema,{contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,subjectId:loaded.context.subject.userId,runId:loaded.key.runId,runDigest:proof.runDigest,reportDigest:loaded.header.reportDigest,status:'reviewed_candidate',source:{kind:source.kind,objectId:source.objectId,variant:source.variant,digest:source.digest},proof,sourceStatus:'current_at_read',sharedStatus:'complete_records_at_read',validity:'snapshot_at_read',nativeAdoption:'not_loaded',legalClearance:false,mediaQualityVerified:false,readOnly:true},'quality current consumption response',32768);
  }
  /** A bounded observation of actual review records, without a global completion claim. */
  async complianceReviewCoverage(input:Context&{command:unknown}){
    const query=capture(EditorialComplianceCoverageQuerySchema,input.command),loaded=await this.load(input,{kind:'compliance',runId:query.runId});
    if(loaded.kind!=='compliance')fail('compliance coverage reader');if(loaded.header.runDigest!==query.expectedRunDigest||loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','compliance coverage report changed');
    const run=loaded.progress.run,totalTargets=run.manifest.length+1,limit=query.limit??20,binding={kind:'compliance-review-coverage',...loaded.context.scope,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,runId:run.runId,runDigest:run.digest,reportDigest:loaded.header.reportDigest,sourceDigest:run.source.digest,limit};
    const start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;if(start>=totalTargets)invalid('compliance coverage position');const end=Math.min(start+limit,totalTargets),items:EditorialComplianceCoverageItem[]=[];
    for(let offset=start;offset<end;offset++){
      const target=offset===0?{kind:'literal' as const}:{kind:'model' as const,index:offset-1};
      if(target.kind==='literal'){
        const resultDigest=hash(run.literal),findingCount=run.literal.findings.length,record=await loaded.store.readReview(loaded.key,target,loaded.host);
        items.push({position:offset,target,resultStatus:'recorded',resultDigest,findingCount,review:complianceCoverageReview(record,{key:loaded.key,runDigest:run.digest,target,resultDigest,findingCount})});
      }else{
        const actual=await loaded.store.readBatch(loaded.key,target.index,loaded.host),saved=loaded.progress.batches.filter(item=>item.index===target.index);
        if(actual.run.digest!==run.digest||saved.length>1||(actual.result?.digest??null)!==(saved[0]?.digest??null))throw new ProjectApplicationError('CONFLICT','compliance coverage batch changed');
        if(!actual.result){items.push({position:offset,target,resultStatus:'not_recorded',resultDigest:null,findingCount:null,review:null});continue;}
        const resultDigest=actual.result.digest,findingCount=actual.result.findings.length;
        items.push({position:offset,target,resultStatus:'recorded',resultDigest,findingCount,review:complianceCoverageReview(actual.review,{key:loaded.key,runDigest:run.digest,target,resultDigest,findingCount})});
      }
    }
    const after=await this.load(input,{kind:'compliance',runId:query.runId});if(after.header.runDigest!==query.expectedRunDigest||after.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','compliance coverage changed during read');
    return captureProjectCommand(EditorialComplianceCoveragePageSchema,{contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,subjectId:loaded.context.subject.userId,kind:'compliance',runId:run.runId,runDigest:run.digest,reportDigest:loaded.header.reportDigest,sourceDigest:run.source.digest,totalTargets,start,end,items,nextCursor:end<totalTargets?encodeReadCursor(binding,{offset:end}):null,validity:'page_observation',readOnly:true,legalClearance:false,advancesStage:false},'compliance review coverage response',983040);
  }
  /** Native precheck coverage is one observed page, never a legal clearance or aggregate approval. */
  async nativeComplianceReviewCoverage(input:Context&{command:unknown}){
    const query=capture(EditorialNativeComplianceCoverageQuerySchema,input.command);
    if(!this.identities||!this.options.screenplayProofs)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','native compliance coverage unavailable');
    const loaded=await this.load(input,{kind:'compliance',runId:query.runId});
    if(loaded.kind!=='compliance')fail('native compliance reader');
    if(loaded.header.runDigest!==query.expectedRunDigest||loaded.header.reportDigest!==query.expectedReportDigest||loaded.header.sources.length!==1||loaded.header.sources[0]!.currentness!=='current')throw new ProjectApplicationError('CONFLICT','native compliance report window');
    const selection=loaded.progress.run.source.selection,native=selection.finalization;
    if(selection.variant!=='reviewed'||native===null||loaded.progress.run.source.corpus.episodeId!==query.episodeId||native.target.projectId!==query.nativeProjectId||native.changeId!==query.scriptChangeId||native.expectedReceiptDigest!==query.expectedScriptDigest)throw new ProjectApplicationError('CONFLICT','native compliance source was not selected');
    const reference=await new EditorialNativeQualitySourceApplication(this.options.tenantId,this.options,this.identities).complianceSource({subject:input.subject,projectId:input.projectId,command:{nativeProjectId:query.nativeProjectId,episodeId:query.episodeId,scriptChangeId:query.scriptChangeId,expectedScriptDigest:query.expectedScriptDigest}});
    const writing=reference.source;
    if(reference.tenantId!==loaded.key.tenantId||reference.projectKey!==loaded.key.projectId||reference.subjectId!==loaded.context.subject.userId||writing.candidateId!==selection.key.candidateId||writing.variant!==selection.variant||writing.expectedPreparationDigest!==selection.expectedPreparationDigest||writing.expectedReviewDigest!==selection.expectedReviewDigest||hash(writing.finalization)!==hash(native))throw new ProjectApplicationError('CONFLICT','native compliance writing source changed');
    // The original coverage flow re-reads report currentness before and after its bounded page.
    const page=await this.complianceReviewCoverage({subject:input.subject,projectId:input.projectId,command:{runId:query.runId,expectedRunDigest:query.expectedRunDigest,expectedReportDigest:query.expectedReportDigest,...(query.cursor?{cursor:query.cursor}:{}),...(query.limit===undefined?{}:{limit:query.limit})}});
    if(page.sourceDigest!==loaded.progress.run.source.digest)throw new ProjectApplicationError('CONFLICT','native compliance coverage source changed');
    return captureProjectCommand(EditorialNativeComplianceCoveragePageSchema,{...page,nativeReference:reference,nativeAdoption:'replayed_for_page',sourceCurrentness:'current_at_page_read'},'native compliance coverage response',983040);
  }
  /** Couple the unchanged quality proof to the actual native selection replayed by consumeCurrent. */
  async nativeQualityConsumption(input:Context&{command:unknown}){
    const query=capture(EditorialNativeConsumptionQuerySchema,input.command);
    if(!this.identities)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','native quality consumption mapping unavailable');
    const loaded=await this.load(input,{kind:'quality',runId:query.runId});if(loaded.kind!=='quality'||!loaded.store.consumeCurrent)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','native quality current consumption unavailable');
    if(loaded.header.runDigest!==query.expectedRunDigest||loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','native quality report window');
    const material=loaded.progress.cycles.at(-1),selection=material?.source.selection;
    if(!material||!selection||selection.kind!=='screenplay'||selection.variant!=='reviewed'||selection.finalization===null||material.source.objectId!==query.episodeId)throw new ProjectApplicationError('CONFLICT','native quality source was not selected');
    const native=selection.finalization,mapped=await this.identities.resolveProject(loaded.context.scope);
    if(mapped.tenantId!==loaded.key.tenantId||mapped.projectId!==loaded.key.projectId)fail('native quality business mapping');
    if(mapped.versionKey.projectId!==query.nativeProjectId||native.target.tenantId!==mapped.versionKey.tenantId||native.target.projectId!==mapped.versionKey.projectId||native.changeId!==query.scriptChangeId||native.expectedReceiptDigest!==query.expectedScriptDigest)throw new ProjectApplicationError('CONFLICT','native quality adoption selection');
    // The original flow replays this exact source (including adoption and current handoff), reads every shared item, and rechecks the report window.
    const value=await this.qualityConsumption({subject:input.subject,projectId:input.projectId,command:{runId:query.runId,expectedRunDigest:query.expectedRunDigest,expectedReportDigest:query.expectedReportDigest}});
    if(value.proof.cycle!==material.record.number||value.source.digest!==material.source.digest||value.proof.stateDigest!==loaded.progress.state.digest||value.source.kind!=='screenplay'||value.source.variant!=='reviewed'||value.source.objectId!==query.episodeId)throw new ProjectApplicationError('CONFLICT','native quality current proof changed');
    return captureProjectCommand(EditorialNativeConsumptionSchema,{...value,nativeAdoption:'replayed_with_quality_source',nativeProjectId:mapped.versionKey.projectId,episodeId:query.episodeId,nativeSource:native},'native quality consumption response',32768);
  }
  private address(query:EditorialPageQuery){
    const index=query.batchIndex!==undefined,phase=query.phase!==undefined,cycle=query.cycle!==undefined;
    if(query.kind==='compliance'){
      if(cycle||phase||!complianceSections.includes(query.section as typeof complianceSections[number]))invalid('compliance section');
      const required=['assessments','raw_outputs','findings','model_receipts'].includes(query.section);if(required&&!index||index&&!required&&query.section!=='human_reviews')invalid('compliance batch address');
    }else{
      if(!qualitySections.includes(query.section as typeof qualitySections[number]))invalid('quality section');
      const global=['policy','controls'].includes(query.section),batch=['units','common','topics','assessments','raw_outputs','findings','model_receipts'].includes(query.section),phased=batch||query.section==='manifest';
      if(cycle===global||phase!==phased||index!==batch)invalid('quality section address');
    }
    return {cycle:query.cycle??null,phase:query.phase??null,batchIndex:query.batchIndex??null,section:query.section};
  }
  private async slice(input:Context,query:EditorialPageQuery){
    const address=this.address(query),loaded=await this.load(input,query);if(loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','editorial report changed');
    let rows:readonly unknown[]=[],availability:'ready'|'missing'='ready',targetResultDigest:string|null=null;
    if(loaded.kind==='compliance'){
      const run=loaded.progress.run;
      if(query.section==='policy')rows=[run.policy];
      else if(query.section==='literal_findings'){rows=run.literal.findings;targetResultDigest=hash(run.literal);}
      else if(query.section==='segments')rows=run.source.corpus.segments;
      else if(query.section==='manifest')rows=run.manifest.map(entry=>({...entry,recordedDigest:loaded.progress.batches.find(batch=>batch.index===entry.index)?.digest??null}));
      else if(query.section==='human_reviews'&&query.batchIndex===undefined){const review=await loaded.store.readReview(loaded.key,{kind:'literal'},loaded.host);rows=review?[review]:[];if(!review)availability='missing';}
      else{
        const batch=await loaded.store.readBatch(loaded.key,query.batchIndex!,loaded.host);if(!batch.result)availability='missing';
        if(query.section==='human_reviews'){rows=batch.review?[batch.review]:[];if(!batch.review)availability='missing';}
        else if(batch.result){rows=query.section==='assessments'?batch.result.normalized.assessments:query.section==='findings'?batch.result.findings:query.section==='raw_outputs'?[batch.result.rawOutput]:[batch.result.model];targetResultDigest=batch.result.digest;}
      }
    }else{
      const {progress}=loaded;
      if(query.section==='policy')rows=[progress.run.policy];
      else if(query.section==='controls')rows=progress.controls;
      else{
        const material=progress.cycles.find(cycle=>cycle.record.number===query.cycle);if(!material)invalid('quality cycle');
        if(query.section==='structural'){rows=material.preparation.gates.findings;targetResultDigest=material.preparation.digest;}
        else if(query.section==='configured'){rows=material.preparation.catalog.findings;targetResultDigest=material.preparation.digest;}
        else if(query.section==='unknown_roles'){rows=material.preparation.unknownRoles;targetResultDigest=material.preparation.digest;}
        else if(query.section==='scores')rows=material.preparation.catalog.scores;
        else if(query.section==='stages')rows=progress.state.projection.cycles.find(cycle=>cycle.number===query.cycle)?.stages??[];
        else{
          const plan=material.plan?.phases[query.phase!];if(!plan){availability='missing';}
          else if(query.section==='manifest')rows=plan.batches.map(batch=>({index:batch.index,digest:hash(batch),unitCount:batch.units.length,unitIds:batch.units.map(unit=>unit.id),recorded:'not_loaded'}));
          else{
            const batch=plan.batches[query.batchIndex!];if(!batch)invalid('quality batch');
            if(query.section==='units')rows=batch.units;
            else if(query.section==='common')rows=batch.common;
            else if(query.section==='topics')rows=plan.topics;
            else{const result=await loaded.store.readBatch(loaded.key,{cycle:query.cycle!,phase:query.phase!,index:query.batchIndex!},loaded.host);if(!result.result)availability='missing';else{rows=query.section==='assessments'?result.result.normalized.assessments:query.section==='findings'?result.result.findings:query.section==='raw_outputs'?[result.result.rawOutput]:[result.result.model];targetResultDigest=result.result.digest;}}
          }
        }
      }
    }
    const sliceDigest=hash({reportDigest:loaded.header.reportDigest,address,availability,rows}),binding={kind:'editorial-read',tenantId:loaded.key.tenantId,projectId:loaded.key.projectId,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,runId:query.runId,reportKind:query.kind,reportDigest:loaded.header.reportDigest,address,sliceDigest};
    return {loaded,address,rows,availability,sliceDigest,binding,targetResultDigest};
  }
  async complianceContext(input:Context&{command:unknown}){
    const query=capture(EditorialComplianceQuerySchema,input.command),slice=await this.slice(input,{kind:'compliance',runId:query.runId,expectedReportDigest:query.expectedReportDigest,section:query.target.kind==='literal'?'literal_findings':'findings',...(query.target.kind==='model'?{batchIndex:query.target.index}:{})});
    if(slice.loaded.kind!=='compliance'||slice.availability!=='ready'||!slice.targetResultDigest)throw new ProjectApplicationError('CONFLICT','compliance review result unavailable');
    const loaded=slice.loaded,record=await loaded.store.readReview(loaded.key,query.target,loaded.host),source=loaded.header.sources[0]!;
    if(record&&(record.key.tenantId!==loaded.key.tenantId||record.key.projectId!==loaded.key.projectId||record.key.runId!==loaded.key.runId||record.runDigest!==loaded.header.runDigest||hash(record.target)!==hash(query.target)||record.resultDigest!==slice.targetResultDigest||record.dispositions.length!==slice.rows.length))fail('compliance prior review context');
    let reason:EditorialComplianceContext['reason']='available';
    if(!this.options.complianceWritingEnabled)reason='writes_disabled';
    else if(!loaded.store.review)reason='writer_not_configured';
    else if(!permissionsFor(loaded.context.subject,this.options.tenantId,loaded.key.projectId).includes('candidate:review'))reason='role_read_only';
    else if(record)reason='already_reviewed';
    else if(source.currentness!=='current')reason='source_changed';
    return captureProjectCommand(EditorialComplianceContextSchema,{contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,kind:'compliance',runId:loaded.key.runId,runDigest:loaded.header.runDigest,reportDigest:loaded.header.reportDigest,sourceDigest:source.digest,sourceCurrentness:source.currentness,target:query.target,resultDigest:slice.targetResultDigest,total:slice.rows.length,findingSliceDigest:slice.sliceDigest,recordedReview:record?{actorId:record.actorId,at:record.at,digest:record.digest,resultDigest:record.resultDigest,total:record.dispositions.length,record:editorialRow('human_reviews',record,0).record}:null,canReview:reason==='available',reason,legalClearance:false,advancesStage:false},'compliance human review context',983040);
  }
  async complianceReview(input:Context&{command:unknown}){
    const command=captureProjectCommand(EditorialComplianceCommandSchema,input.command,'compliance human review command',EDITORIAL_COMPLIANCE_COMMAND_BYTES),context=this.scope(input,'compliance'),store=this.options.compliance;
    if(!this.options.complianceWritingEnabled||!store?.review)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','compliance human review writing disabled');
    const key={...context.scope,runId:command.runId};
    // Native exact-coverage normalization and immutable prior ACK lookup stay ahead of fresh-source requirements.
    const record=await store.review(key,{target:command.target,resultDigest:command.resultDigest,dispositions:command.dispositions},context.host as ComplianceHost),decisionDigest=complianceDecisionDigest(record);
    if(record.version!==1||record.kind!=='advisory_human_review'||record.key.tenantId!==key.tenantId||record.key.projectId!==key.projectId||record.key.runId!==key.runId||hash(record.target)!==hash(command.target)||record.resultDigest!==command.resultDigest||record.actorId!==context.subject.userId||record.dispositions.length!==command.dispositions.length||decisionDigest!==complianceDecisionDigest(command))fail('compliance human review acknowledgement');
    return captureProjectCommand(EditorialComplianceReceiptSchema,{contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,kind:'compliance',runId:key.runId,runDigest:record.runDigest,target:record.target,resultDigest:record.resultDigest,total:record.dispositions.length,actorId:record.actorId,at:record.at,digest:record.digest,decisionDigest,record:editorialRow('human_reviews',record,0).record,sourceStatus:'historical_integrity',legalClearance:false,mediaQualityVerified:false,advancesStage:false},'compliance human review acknowledgement',983040);
  }
  async resolutionContext(input:Context&{command:unknown}){
    const query=capture(EditorialResolutionQuerySchema,input.command),loaded=await this.load(input,query);
    if(loaded.kind!=='quality'||loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','quality resolution report changed');
    if(!loaded.store.readResolution)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality cycle resolution reader unavailable');
    const snapshot=await loaded.store.readResolution(loaded.key,query.cycle,loaded.progress.state.digest,loaded.host),source=loaded.header.sources.find(source=>source.cycle===query.cycle),summary=loaded.header.waiverSummaries.find(row=>row.cycle===query.cycle);
    if(!source||snapshot.key.tenantId!==loaded.key.tenantId||snapshot.key.projectId!==loaded.key.projectId||snapshot.key.runId!==loaded.key.runId||snapshot.runDigest!==loaded.header.runDigest||snapshot.cycle!==query.cycle||snapshot.sourceDigest!==source.digest||snapshot.stateDigest!==loaded.progress.state.digest)fail('quality cycle resolution context binding');
    if(summary&&snapshot.resolution&&summary.digest!==snapshot.resolution.waiverDigest)throw new ProjectApplicationError('CONFLICT','quality resolution reason set changed');
    const pending=snapshot.resolution?snapshot.nonWaivable+snapshot.resolution.openGateWaivable+snapshot.resolution.openStageIssues.reduce((sum,value)=>sum+value,0):null;
    const projectedStatus:EditorialResolutionContext['projectedStatus']=pending===null?null:pending===0?'reviewed_candidate':query.cycle===1?'revision_required':'needs_human';
    let reason:EditorialResolutionContext['reason']='available';
    if(!this.options.resolutionWritingEnabled)reason='writes_disabled';
    else if(!loaded.store.resolveCycle)reason='writer_not_configured';
    else if(!permissionsFor(loaded.context.subject,this.options.tenantId,loaded.key.projectId).includes('candidate:review'))reason='role_read_only';
    else if(snapshot.latestCycle!==query.cycle||snapshot.resolved||snapshot.status!=='awaiting_resolution'&&snapshot.stages.length===3)reason='closed_cycle';
    else if(snapshot.stages.length!==3||!snapshot.resolution)reason='incomplete_stages';
    else if(source.currentness!=='current')reason='source_changed';
    return captureProjectCommand(EditorialResolutionContextSchema,{contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,kind:'quality',runId:loaded.key.runId,runDigest:snapshot.runDigest,reportDigest:loaded.header.reportDigest,cycle:query.cycle,sourceDigest:snapshot.sourceDigest,stateDigest:snapshot.stateDigest,status:snapshot.status,latestCycle:snapshot.latestCycle,nonWaivable:snapshot.nonWaivable,stages:snapshot.stages.map(stage=>({phase:stage.phase,expectedBatches:stage.expectedBatches,completedBatches:stage.completedBatches,issueCount:stage.issueCount,digest:stage.digest})),resolution:snapshot.resolution,resolved:snapshot.resolved,projectedStatus,canResolve:reason==='available',reason},'quality cycle resolution context',983040);
  }
  async resolve(input:Context&{command:unknown}){
    const command=capture(EditorialResolveCommandSchema,input.command),context=this.scope(input,'quality'),store=this.options.quality;
    if(!this.options.resolutionWritingEnabled||!store?.resolveCycle||!store.readResolution)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality cycle resolution writing disabled');
    const key={...context.scope,runId:command.runId},host=context.host as QualityHost;
    // The existing transaction recovers its immutable control first. Do not pre-read a current report and obstruct a lost ACK.
    const saved=await store.resolveCycle(key,command.cycle,command.expectedStateDigest,host,{runDigest:command.expectedRunDigest,sourceDigest:command.expectedSourceDigest,waiverDigest:command.expectedWaiverDigest}),state=validateQualityReview(saved,saved.digest);
    const cycle=state.projection.cycles.at(-1),event=state.events.at(-1);
    if(!cycle||cycle.number!==command.cycle||!cycle.resolution||event?.kind!=='resolution'||cycle.source.digest!==command.expectedSourceDigest||cycle.resolution.waiverDigest!==command.expectedWaiverDigest)fail('quality cycle resolution acknowledgement');
    const progress=await store.read(key,host),index=progress.controls.findIndex(control=>(control.state as QualityReview).digest===state.digest),record=progress.controls[index];
    if(!record||progress.run.digest!==command.expectedRunDigest||record.runDigest!==command.expectedRunDigest||record.key.tenantId!==key.tenantId||record.key.projectId!==key.projectId||record.key.runId!==key.runId||record.actorId!==context.subject.userId||record.sequence!==state.events.length)fail('quality cycle control acknowledgement');
    const prior=index===0?progress.run.initialState.digest:(progress.controls[index-1]!.state as QualityReview).digest;
    if(prior!==command.expectedStateDigest)fail('quality cycle prior state acknowledgement');
    validateQualityReview(record.state,state.digest);
    return captureProjectCommand(EditorialResolveReceiptSchema,{contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,kind:'quality',runId:key.runId,runDigest:record.runDigest,cycle:command.cycle,sourceDigest:cycle.source.digest,expectedStateDigest:command.expectedStateDigest,expectedWaiverDigest:command.expectedWaiverDigest,stateDigest:state.digest,status:state.projection.status,resolution:cycle.resolution,control:{sequence:record.sequence,actorId:record.actorId,at:record.at,digest:record.digest,requestDigest:record.requestDigest},record:editorialRow('controls',record,index).record,question:state.projection.question?editorialRow('question',state.projection.question,0).record:null,sourceStatus:'historical_integrity',nativeAdopted:false,mediaQualityVerified:false},'quality cycle resolution acknowledgement',983040);
  }
  async waiverContext(input:Context&{command:unknown}){
    const query=capture(EditorialWaiverContextQuerySchema,input.command),slice=await this.slice(input,{kind:'quality',runId:query.runId,expectedReportDigest:query.expectedReportDigest,section:query.section,cycle:query.cycle,...(query.phase?{phase:query.phase}:{}),...(query.batchIndex!==undefined?{batchIndex:query.batchIndex}:{})});
    if(slice.loaded.kind!=='quality'||slice.availability!=='ready'||!slice.targetResultDigest)throw new ProjectApplicationError('CONFLICT','quality reason target unavailable');
    const index=slice.rows.findIndex(row=>row!==null&&typeof row==='object'&&!Array.isArray(row)&&'id' in row&&row.id===query.findingId);if(index<0)throw new ProjectApplicationError('NOT_FOUND','quality reason finding');
    const parsed=QualityFindingSchema.safeParse(slice.rows[index]);if(!parsed.success)fail('quality reason stored finding');const finding=parsed.data,progress=slice.loaded.progress,material=progress.cycles.find(cycle=>cycle.record.number===query.cycle),source=slice.loaded.header.sources.find(source=>source.cycle===query.cycle),active=progress.state.projection.cycles.at(-1);
    if(!material||!source||finding.sourceDigest!==material.source.digest)fail('quality reason source binding');
    let reason:EditorialWaiverContext['reason']='available';
    if(!this.options.reasonWritingEnabled)reason='writes_disabled';
    else if(!this.options.quality?.waive)reason='writer_not_configured';
    else if(!permissionsFor(slice.loaded.context.subject,this.options.tenantId,slice.loaded.key.projectId).includes('candidate:review'))reason='role_read_only';
    else if(!finding.waivable)reason='not_waivable';
    else if(active?.number!==query.cycle||active.resolution!==null||progress.state.projection.status==='needs_human')reason='closed_cycle';
    else if(source.currentness!=='current')reason='source_changed';
    const target=query.section==='findings'?{kind:'model' as const,phase:query.phase!,index:query.batchIndex!}:{kind:'free' as const};
    return captureProjectCommand(EditorialWaiverContextSchema,{contractVersion:1,tenantId:slice.loaded.key.tenantId,projectKey:slice.loaded.key.projectId,kind:'quality',runId:query.runId,runDigest:progress.run.digest,reportDigest:slice.loaded.header.reportDigest,sourceDigest:finding.sourceDigest,stateDigest:progress.state.digest,cycle:query.cycle,target,resultDigest:slice.targetResultDigest,findingId:finding.id,code:finding.code,problem:finding.issue.problem,waivable:finding.waivable,record:editorialRow(query.section,finding,index).record,canRecord:reason==='available',reason},'quality reason context response',983040);
  }
  async waive(input:Context&{command:unknown}){
    const command=capture(EditorialWaiveCommandSchema,input.command),context=this.scope(input,'quality'),store=this.options.quality;
    if(!this.options.reasonWritingEnabled||!store?.waive)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality reason writing disabled');
    const key={...context.scope,runId:command.runId};
    // Keep original immutable ACK lookup ahead of fresh-source/window checks inside the existing domain transaction.
    const saved=await store.waive(key,{cycle:command.cycle,target:command.target,resultDigest:command.resultDigest,findings:[command.finding]},context.host as QualityHost);
    if(saved.length!==1)fail('quality reason acknowledgement count');const record=saved[0]!;
    if(record.key.tenantId!==key.tenantId||record.key.projectId!==key.projectId||record.key.runId!==key.runId||record.cycle!==command.cycle||hash(record.target)!==hash(command.target)||record.resultDigest!==command.resultDigest||record.findingId!==command.finding.id||record.reason!==command.finding.reason||record.actorId!==context.subject.userId)fail('quality reason acknowledgement binding');
    return captureProjectCommand(EditorialWaiveReceiptSchema,{contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,kind:'quality',runId:key.runId,record,sourceStatus:'historical_integrity',advancesStage:false},'quality reason acknowledgement',983040);
  }
  private body(slice:Awaited<ReturnType<EditorialApplication['slice']>>){return {contractVersion:1 as const,tenantId:slice.loaded.key.tenantId,projectKey:slice.loaded.key.projectId,kind:slice.loaded.kind,runId:slice.loaded.key.runId,reportDigest:slice.loaded.header.reportDigest,sliceDigest:slice.sliceDigest,...slice.address};}
  async page(input:Context&{command:unknown}){
    const query=capture(EditorialPageQuerySchema,input.command);
    if(query.section==='waivers'){
      const frame=await this.waiverFrame(input,query),start=query.cursor?decodeReadCursor(frame.binding,query.cursor,position).offset:0;if(start>=frame.summary.total&&start!==0)invalid('quality human reasons page position');
      const rows=await this.waiverRows(frame,start,query.limit??20),selected=rows.map((row,index)=>editorialRow(query.section,row,start+index));
      return fitSharedRows(EditorialPageSchema,selected,items=>({...this.body(frame),availability:'ready',total:frame.summary.total,items,nextCursor:start+items.length<frame.summary.total?encodeReadCursor(frame.binding,{offset:start+items.length}):null}));
    }
    const slice=await this.slice(input,query),start=query.cursor?decodeReadCursor(slice.binding,query.cursor,position).offset:0;
    if(start>=slice.rows.length&&start!==0)invalid('page position');const selected=slice.rows.slice(start,start+(query.limit??20)).map((row,index)=>editorialRow(query.section,row,start+index));
    return fitSharedRows(EditorialPageSchema,selected,items=>({...this.body(slice),availability:slice.availability,total:slice.rows.length,items,nextCursor:start+items.length<slice.rows.length?encodeReadCursor(slice.binding,{offset:start+items.length}):null}));
  }
  async complianceReviewFinding(input:Context&{command:unknown}){
    const query=capture(EditorialComplianceReviewFindingQuerySchema,input.command),batch=query.target.kind==='model'?{batchIndex:query.target.index}:{},address={kind:query.kind,runId:query.runId,expectedReportDigest:query.expectedReportDigest,...batch};
    const reviewSlice=await this.slice(input,{...address,section:'human_reviews'});
    if(reviewSlice.loaded.kind!=='compliance'||reviewSlice.availability!=='ready'||reviewSlice.rows.length!==1||reviewSlice.loaded.header.runDigest!==query.expectedRunDigest||reviewSlice.loaded.progress.run.source.digest!==query.expectedSourceDigest)throw new ProjectApplicationError('CONFLICT','editorial saved review finding window');
    const raw=reviewSlice.rows[0],review=captureProjectCommand(EditorialComplianceStoredReviewSchema,raw,'editorial saved review finding record',EDITORIAL_COMPLIANCE_COMMAND_BYTES),disposition=review.dispositions[query.dispositionIndex];
    const {digest:reviewDigest,...reviewBody}=review;if(hash(reviewBody)!==reviewDigest)fail('saved review audit digest');
    if(review.digest!==query.expectedReviewDigest||editorialBytes(raw).digest!==query.expectedReviewValueDigest||review.resultDigest!==query.expectedResultDigest||review.key.tenantId!==reviewSlice.loaded.key.tenantId||review.key.projectId!==reviewSlice.loaded.key.projectId||review.key.runId!==query.runId||review.runDigest!==query.expectedRunDigest||hash(review.target)!==hash(query.target)||!disposition||disposition.findingId!==query.findingId)throw new ProjectApplicationError('CONFLICT','editorial saved disposition binding');
    const section=query.target.kind==='literal'?'literal_findings' as const:'findings' as const,findings=await this.slice(input,{...address,section});
    if(findings.loaded.kind!=='compliance'||findings.availability!=='ready'||findings.targetResultDigest!==review.resultDigest||findings.loaded.header.runDigest!==query.expectedRunDigest||findings.loaded.progress.run.source.digest!==query.expectedSourceDigest)throw new ProjectApplicationError('CONFLICT','editorial saved disposition result');
    const matches=findings.rows.map((row,index)=>({row,index})).filter(({row})=>row!==null&&typeof row==='object'&&'id' in row&&row.id===disposition.findingId);
    if(matches.length!==1)fail('saved disposition original finding');const match=matches[0]!,data=editorialBytes(match.row);
    const finding=await this.complianceRecord({...input,command:{...address,section,expectedRunDigest:query.expectedRunDigest,expectedSourceDigest:query.expectedSourceDigest,index:match.index,expectedDigest:data.digest,expectedSliceDigest:findings.sliceDigest}});
    return captureProjectCommand(EditorialComplianceReviewFindingSchema,{contractVersion:1,target:review.target,reviewDigest:review.digest,reviewValueDigest:query.expectedReviewValueDigest,resultDigest:review.resultDigest,dispositionIndex:query.dispositionIndex,disposition,finding,readOnly:true,legalClearance:false},'editorial saved review finding response',983040);
  }
  async complianceRecord(input:Context&{command:unknown}){
    const query=capture(EditorialComplianceRecordQuerySchema,input.command),address={kind:query.kind,runId:query.runId,expectedReportDigest:query.expectedReportDigest,section:query.section,...(query.batchIndex!==undefined?{batchIndex:query.batchIndex}:{})},slice=await this.slice(input,address);
    if(slice.loaded.kind!=='compliance'||slice.availability!=='ready'||slice.sliceDigest!==query.expectedSliceDigest||slice.loaded.header.runDigest!==query.expectedRunDigest)throw new ProjectApplicationError('CONFLICT','editorial compliance record window');
    const run=slice.loaded.progress.run;if(run.source.digest!==query.expectedSourceDigest)throw new ProjectApplicationError('CONFLICT','editorial compliance record source');
    const row=slice.rows[query.index];if(row===undefined)throw new ProjectApplicationError('NOT_FOUND','editorial compliance row');const data=editorialBytes(row);if(data.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','editorial compliance primary record');
    const result=query.batchIndex!==undefined?(await slice.loaded.store.readBatch(slice.loaded.key,query.batchIndex,slice.loaded.host)).result:null;
    if(query.batchIndex!==undefined&&(!result||result.digest!==slice.targetResultDigest))throw new ProjectApplicationError('CONFLICT','editorial compliance classification result');
    const context=complianceRecordContext(run,query.section,row,result?.normalized.assessments);
    return captureProjectCommand(EditorialComplianceRecordSchema,{contractVersion:1,tenantId:slice.loaded.key.tenantId,projectKey:slice.loaded.key.projectId,kind:'compliance',runId:query.runId,runDigest:run.digest,reportDigest:slice.loaded.header.reportDigest,sliceDigest:slice.sliceDigest,section:query.section,batchIndex:query.batchIndex??null,index:query.index,recordDigest:data.digest,sourceDigest:run.source.digest,episodeId:run.source.corpus.episodeId,...context,sourceStatus:'historical_precheck_material',requiresHumanReview:true,legalClearance:false,readOnly:true},'editorial compliance record response',983040);
  }
  async findingSource(input:Context&{command:unknown}){
    const query=capture(EditorialFindingSourceQuerySchema,input.command),address={kind:query.kind,runId:query.runId,expectedReportDigest:query.expectedReportDigest,section:query.section,cycle:query.cycle,...(query.phase?{phase:query.phase}:{}),...(query.batchIndex!==undefined?{batchIndex:query.batchIndex}:{})},slice=await this.slice(input,address);
    if(slice.loaded.kind!=='quality'||slice.availability!=='ready'||slice.sliceDigest!==query.expectedSliceDigest||slice.loaded.header.runDigest!==query.expectedRunDigest)throw new ProjectApplicationError('CONFLICT','editorial finding source window');
    const row=slice.rows[query.index];if(row===undefined)throw new ProjectApplicationError('NOT_FOUND','editorial finding row');const data=editorialBytes(row);if(data.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','editorial finding record');
    const finding=captureProjectCommand(QualityFindingSchema,row,'editorial historical finding',131072),materials=slice.loaded.progress.cycles.filter(item=>item.record.number===query.cycle);
    if(materials.length!==1)fail('finding source cycle');const material=materials[0]!,source=material.source,origin=query.section==='structural'?'structural':query.section==='configured'?'configured':'model';
    if(finding.id!==query.findingId||finding.id!==finding.issue.issueId||finding.sourceDigest!==query.expectedSourceDigest||source.digest!==query.expectedSourceDigest||finding.issue.scope.tenantId!==slice.loaded.key.tenantId||finding.issue.scope.projectId!==slice.loaded.key.projectId||finding.issue.objectId!==source.objectId||finding.issue.evidenceScope!=='text'||finding.origin!==origin||query.phase!==undefined&&finding.phase!==query.phase)throw new ProjectApplicationError('CONFLICT','editorial finding source binding');
    // Free-gate failures have no model plan, but retain the same immutable logical source fields.
    const root=material.plan?.root??{...source.subject,upstream:source.upstream,names:source.names,unknownPrincipalIds:source.unknownPrincipalIds},{text,evidence}=findingSourceText(root,finding,query.evidenceIndex),limit=query.limit??12000;
    const binding={...slice.binding,kind:'editorial-finding-source',index:query.index,recordDigest:data.digest,sourceDigest:source.digest,findingId:finding.id,evidenceIndex:query.evidenceIndex,mode:query.mode,limit};
    const initial=query.mode==='start'?0:Math.max(0,evidence.start-Math.min(600,Math.floor((limit-evidence.quote.length)/2)));
    let start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:initial;if(!query.cursor&&splitsFindingSourcePair(text,start))start--;
    if(start>=text.length||splitsFindingSourcePair(text,start))invalid('finding source position');let end=Math.min(start+limit,text.length);if(splitsFindingSourcePair(text,end))end--;
    return captureProjectCommand(EditorialFindingSourcePageSchema,{...this.body(slice),runDigest:slice.loaded.header.runDigest,index:query.index,recordDigest:data.digest,sourceDigest:source.digest,objectId:source.objectId,findingId:finding.id,findingPhase:finding.phase,evidenceIndex:query.evidenceIndex,evidence,mode:query.mode,total:text.length,start,end,text:text.slice(start,end),nextCursor:end<text.length?encodeReadCursor(binding,{offset:end}):null,sourceStatus:'historical_review_material',readOnly:true},'editorial finding source response',983040);
  }
  async value(input:Context&{command:unknown}){
    const query=capture(EditorialValueQuerySchema,input.command),address={kind:query.kind,runId:query.runId,expectedReportDigest:query.expectedReportDigest,section:query.section,...(query.cycle?{cycle:query.cycle}:{}),...(query.phase?{phase:query.phase}:{}),...(query.batchIndex!==undefined?{batchIndex:query.batchIndex}:{})};
    if(query.section==='waivers'){
      const frame=await this.waiverFrame(input,address);if(query.index>=frame.summary.total)throw new ProjectApplicationError('NOT_FOUND','quality human reason');
      const rows=await this.waiverRows(frame,query.index,1),row=rows[0];if(!row)fail('quality human reason value');return this.valuePage(frame,query,row);
    }
    const slice=await this.slice(input,address),row=slice.rows[query.index];if(row===undefined)throw new ProjectApplicationError('NOT_FOUND','editorial row');return this.valuePage(slice,query,row);
  }
  private valuePage(slice:Awaited<ReturnType<EditorialApplication['slice']>>,query:Readonly<EditorialValueQuery>,row:unknown){
    if(slice.sliceDigest!==query.expectedSliceDigest)throw new ProjectApplicationError('CONFLICT','editorial slice changed');
    const data=editorialBytes(row);if(data.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','editorial row changed');
    const binding={...slice.binding,index:query.index,digest:data.digest},offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;if(offset>=data.bytes.length)invalid('value offset');const end=Math.min(offset+(query.limit??65536),data.bytes.length);
    return captureProjectCommand(EditorialValuePageSchema,{...this.body(slice),index:query.index,digest:data.digest,total:data.bytes.length,offset,data:data.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<data.bytes.length?encodeReadCursor(binding,{offset:end}):null},'editorial value response',983040);
  }
}
