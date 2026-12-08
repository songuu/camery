import {permissionsFor} from '@camery/access';
import {z} from 'zod';
import {ScreenplayDraftSchema,SCREENPLAY_DRAFT_BYTES,inspectScreenplayDraft} from '@camery/script/screenplay';
import {createScreenplayCandidate} from '@camery/script/screenplay/node';
import type {ScreenplayCandidate} from '@camery/script/screenplay/node';
import {ScreenplayReviewPreviewCommandSchema,ScreenplayReviewPreviewSchema,ScreenplayReviewIssuesQuerySchema,ScreenplayReviewIssuesPageSchema,ScreenplayReviewValueQuerySchema,ScreenplayReviewValuePageSchema,ScreenplayReviewCommandSchema,ScreenplayReviewReceiptSchema,SCREENPLAY_REVIEW_COMMAND_BYTES} from '@camery/ir/screenplay-review';
import type {ScreenplayReviewPreviewCommand,ScreenplayReviewPreview} from '@camery/ir/screenplay-review';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';
import {editorialBytes,editorialRow} from './records.js';
import {ScreenplayRecordsApplication} from './screenplay-records-application.js';
import {ScreenplayReferenceQuerySchema,ScreenplayReferencePageSchema} from '@camery/ir/screenplay-review';
import {ScreenplayStructureQuerySchema,ScreenplayStructureContextSchema,type ScreenplayStructureQuery} from '@camery/ir/screenplay-review';
import {ScreenplayCitationCatalogQuerySchema,ScreenplayCitationCatalogPageSchema,ScreenplayCitationQuotesQuerySchema,ScreenplayCitationQuotesPageSchema} from '@camery/ir/screenplay-review';
import {ScreenplayPreviousQuerySchema,ScreenplayPreviousPageSchema} from '@camery/ir/screenplay-review';

interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'screenplay review command',SCREENPLAY_REVIEW_COMMAND_BYTES);
const hash=(input:unknown)=>projectCommandDigest(input,67108864,'screenplay review digest');
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
function fail(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','screenplay review '+operation);}

/** Preview recomputes domain artifacts without writing; saving delegates to the original immutable review transaction. */
export class ScreenplayReviewApplication extends ScreenplayRecordsApplication{
  private async referenceSource(input:Context,query:ScreenplayStructureQuery){
    const loaded=await this.load(input,{candidateId:query.candidateId,variant:'candidate'}),p=loaded.progress.preparation;
    if(query.candidateDigest!==p.candidate.digest||query.expectedPreparationDigest!==p.digest||query.expectedContextDigest!==loaded.header.contextDigest||query.expectedReportDigest!==loaded.header.reportDigest)throw new ProjectApplicationError('CONFLICT','screenplay reference source changed');
    return loaded;
  }
  async structureContext(input:Context&{command:unknown}){
    const query=captureProjectCommand(ScreenplayStructureQuerySchema,input.command,'screenplay structure context query',32768),loaded=await this.referenceSource(input,query),p=loaded.progress.preparation;
    const body={contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,subjectId:loaded.context.subject.userId,candidateId:loaded.key.candidateId,candidateDigest:p.candidate.digest,preparationDigest:p.digest,contextDigest:loaded.header.contextDigest,reportDigest:loaded.header.reportDigest,episode:{id:p.context.episode.id,number:p.context.episode.number,title:p.context.episode.title},outlineHooks:{opening:p.context.outline.openingHook,closing:p.context.outline.cliffhanger},firstEpisode:p.context.rules.firstEpisode,baseCurrentness:loaded.header.baseCurrentness,sourceStatus:'frozen_context_metadata',authority:'editing_guidance_only',readOnly:true};
    return captureProjectCommand(ScreenplayStructureContextSchema,{...body,digest:hash(body)},'screenplay structure context response',32768);
  }
  /** Select only from the original preparation context; directory metadata is never new source authority. */
  async references(input:Context&{command:unknown}){
    const query=captureProjectCommand(ScreenplayReferenceQuerySchema,input.command,'screenplay reference directory query',32768),loaded=await this.referenceSource(input,query),p=loaded.progress.preparation;
    const original=query.collection==='characters'?p.context.characters.map(row=>({id:row.id,version:row.version,label:row.name,order:null})):query.collection==='locations'?p.context.locations.map(row=>({id:row.id,version:row.version,label:row.name,order:null})):p.context.outline.beats.map(row=>({id:row.ref.id,version:row.ref.version,label:row.goal,order:row.order}));
    const term=query.search.trim().toLowerCase(),rows=original.filter(row=>!term||row.id.toLowerCase().includes(term)||row.label.toLowerCase().includes(term)),catalogDigest=hash({contextDigest:loaded.header.contextDigest,collection:query.collection,search:query.search,rows});
    const binding={kind:'screenplay-reference-catalog',...loaded.key,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,preparationDigest:p.digest,reportDigest:loaded.header.reportDigest,catalogDigest},start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(start>=rows.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','screenplay reference directory position');
    const items=rows.slice(start,start+20).map((row,index)=>({index:start+index,...row}));
    return captureProjectCommand(ScreenplayReferencePageSchema,{contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,subjectId:loaded.context.subject.userId,candidateId:loaded.key.candidateId,candidateDigest:p.candidate.digest,preparationDigest:p.digest,contextDigest:loaded.header.contextDigest,reportDigest:loaded.header.reportDigest,collection:query.collection,search:query.search,catalogDigest,baseCurrentness:loaded.header.baseCurrentness,total:rows.length,items,nextCursor:start+items.length<rows.length?encodeReadCursor(binding,{offset:start+items.length}):null,sourceStatus:'frozen_context_metadata',authority:'selection_only',readOnly:true},'screenplay reference directory response',983040);
  }
  private contextReadBody(loaded:Awaited<ReturnType<ScreenplayReviewApplication['referenceSource']>>){return {contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,subjectId:loaded.context.subject.userId,candidateId:loaded.key.candidateId,candidateDigest:loaded.header.candidateDigest,preparationDigest:loaded.header.preparationDigest,contextDigest:loaded.header.contextDigest,reportDigest:loaded.header.reportDigest,baseCurrentness:loaded.header.baseCurrentness,readOnly:true};}
  async citationCatalog(input:Context&{command:unknown}){
    const query=captureProjectCommand(ScreenplayCitationCatalogQuerySchema,input.command,'screenplay citation catalog query',32768),loaded=await this.referenceSource(input,query),term=query.search.trim().toLowerCase();
    const matches=loaded.progress.preparation.context.references.filter(row=>!term||row.id.toLowerCase().includes(term)||row.path.toLowerCase().includes(term));
    const metadata=matches.map((row,index)=>({index,referenceId:row.id,path:row.path,kind:row.kind,quoteCount:row.quotes.length,textLength:row.text.length})),catalogDigest=hash({contextDigest:loaded.header.contextDigest,search:query.search,metadata});
    const binding={kind:'screenplay-citation-catalog',...loaded.key,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,preparationDigest:loaded.header.preparationDigest,reportDigest:loaded.header.reportDigest,catalogDigest},start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(start>=metadata.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','screenplay citation catalog position');
    const items=metadata.slice(start,start+20).map(row=>({...row,referenceDigest:hash(matches[row.index])}));
    return captureProjectCommand(ScreenplayCitationCatalogPageSchema,{...this.contextReadBody(loaded),search:query.search,catalogDigest,total:metadata.length,items,nextCursor:start+items.length<metadata.length?encodeReadCursor(binding,{offset:start+items.length}):null,sourceStatus:'frozen_context_metadata',authority:'selection_only'},'screenplay citation catalog response',983040);
  }
  async citationQuotes(input:Context&{command:unknown}){
    const query=captureProjectCommand(ScreenplayCitationQuotesQuerySchema,input.command,'screenplay citation evidence query',32768),loaded=await this.referenceSource(input,query),reference=loaded.progress.preparation.context.references.find(row=>row.id===query.referenceId);
    if(!reference)throw new ProjectApplicationError('NOT_FOUND','screenplay citation reference');const referenceDigest=hash(reference);if(referenceDigest!==query.expectedReferenceDigest)throw new ProjectApplicationError('CONFLICT','screenplay citation reference changed');
    const binding={kind:'screenplay-citation-evidence',...loaded.key,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,preparationDigest:loaded.header.preparationDigest,reportDigest:loaded.header.reportDigest,referenceId:reference.id,referenceDigest},start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(start>=reference.quotes.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','screenplay citation evidence position');
    const items=reference.quotes.slice(start,start+20).map((quote,index)=>({index:start+index,quote,digest:hash({referenceDigest,index:start+index,quote})}));
    return captureProjectCommand(ScreenplayCitationQuotesPageSchema,{...this.contextReadBody(loaded),referenceId:reference.id,referenceDigest,path:reference.path,kind:reference.kind,total:reference.quotes.length,items,nextCursor:start+items.length<reference.quotes.length?encodeReadCursor(binding,{offset:start+items.length}):null,sourceStatus:'registered_quote_evidence',authority:'citation_evidence_only'},'screenplay citation evidence response',983040);
  }
  async previousLedger(input:Context&{command:unknown}){
    const query=captureProjectCommand(ScreenplayPreviousQuerySchema,input.command,'screenplay frozen predecessor query',32768),loaded=await this.referenceSource(input,query),prior=loaded.progress.preparation.context.previous;
    const previous=prior?{episode:prior.episode,snapshot:prior.snapshot,adoptedRevision:prior.adoptedRevision,proofDigest:prior.proofDigest,ledgerDigest:hash(prior.ledger),nativeProjectId:prior.ledger.projectId,packageId:prior.ledger.packageId,ledgerSnapshotRevision:prior.ledger.snapshotRevision}:null,term=query.search.trim().toLowerCase();
    const rows:unknown[]=prior===null?[]:query.collection==='facts'?prior.ledger.facts.filter(row=>!term||row.id.toLowerCase().includes(term)||row.text.toLowerCase().includes(term)):query.collection==='knowledge'?prior.ledger.knowledge.filter(row=>!term||row.characterId.toLowerCase().includes(term)||row.factId.toLowerCase().includes(term)):query.collection==='characters'?prior.ledger.characters.filter(row=>!term||row.value.characterId.toLowerCase().includes(term)||row.value.summary.toLowerCase().includes(term)):prior.ledger.threads.filter(row=>!term||row.id.toLowerCase().includes(term)||row.summary.toLowerCase().includes(term));
    const catalogDigest=hash({contextDigest:loaded.header.contextDigest,previous,collection:query.collection,search:query.search,rows}),binding={kind:'screenplay-frozen-predecessor',...loaded.key,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,preparationDigest:loaded.header.preparationDigest,reportDigest:loaded.header.reportDigest,catalogDigest},start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(start>=rows.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','screenplay frozen predecessor position');
    const items=rows.slice(start,start+20).map((record,index)=>({index:start+index,digest:hash(record),record}));
    return captureProjectCommand(ScreenplayPreviousPageSchema,{...this.contextReadBody(loaded),collection:query.collection,search:query.search,catalogDigest,previous,total:rows.length,items,nextCursor:start+items.length<rows.length?encodeReadCursor(binding,{offset:start+items.length}):null,sourceStatus:'frozen_predecessor_evidence',authority:'historical_constraints_only'},'screenplay frozen predecessor response',983040);
  }
  private async frame(input:Context,command:ScreenplayReviewPreviewCommand){
    const loaded=await this.load(input,{candidateId:command.candidateId,variant:'candidate'}),p=loaded.progress.preparation;
    if(command.candidateDigest!==p.candidate.digest||command.expectedPreparationDigest!==p.digest)throw new ProjectApplicationError('CONFLICT','screenplay review source changed');
    const draft=captureProjectCommand(ScreenplayDraftSchema,command.draft,'screenplay review draft',SCREENPLAY_DRAFT_BYTES),inspection=inspectScreenplayDraft(p.context,draft);
    const structuralErrors=inspection.issues.some(row=>row.severity==='error');
    const output:ScreenplayCandidate|null=structuralErrors?null:createScreenplayCandidate(loaded.context.scope,p.context,draft),issues=output?.issues??inspection.issues;
    const errorCount=issues.filter(row=>row.severity==='error').length,warningCount=issues.length-errorCount,draftDigest=hash(draft);
    let reason:ScreenplayReviewPreview['reason']='available';
    if(!this.writingEnabled)reason='writes_disabled';
    else if(!this.store?.review)reason='writer_not_configured';
    else if(!permissionsFor(loaded.context.subject,this.tenantId,loaded.key.projectId).includes('candidate:review'))reason='role_read_only';
    else if(loaded.progress.review)reason='already_reviewed';
    else if(!loaded.progress.current)reason='source_changed';
    else if(structuralErrors)reason='structural_errors';
    else if(errorCount>0)reason='unresolved_errors';
    const previewDigest=hash({key:loaded.key,candidateDigest:p.candidate.digest,preparationDigest:p.digest,contextDigest:p.source.contextDigest,draftDigest,outputDigest:output?.digest??null,issues,current:loaded.progress.current,reviewDigest:loaded.progress.review?.digest??null,reason}),issueSliceDigest=hash({previewDigest,section:'issues',rows:issues}),outputSliceDigest=output?hash({previewDigest,section:'output_record',rows:[output]}):null;
    const summary=captureProjectCommand(ScreenplayReviewPreviewSchema,{contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,candidateId:loaded.key.candidateId,candidateDigest:p.candidate.digest,preparationDigest:p.digest,contextDigest:p.source.contextDigest,draftDigest,previewDigest,baseCurrentness:loaded.progress.current?'current':'changed',priorReview:loaded.progress.review?{actorId:loaded.progress.review.actorId,at:loaded.progress.review.at,digest:loaded.progress.review.digest}:null,canReview:reason==='available',reason,outputDigest:output?.digest??null,output:output?editorialRow('output_record',output,0).record:null,outputSliceDigest,timing:output?{estimated:output.timing.total,basis:output.timing.basis,profile:output.timing.profile,targetSeconds:p.context.episode.targetSeconds}:null,errorCount,warningCount,issueTotal:issues.length,issueSliceDigest,sourceStatus:'ephemeral_preview',timingMeasured:false,nativeAdopted:false},'screenplay review preview',983040);
    return {loaded,issues,output,summary,issueSliceDigest,outputSliceDigest};
  }
  async preview(input:Context&{command:unknown}){return (await this.frame(input,capture(ScreenplayReviewPreviewCommandSchema,input.command))).summary;}
  private binding(frame:Awaited<ReturnType<ScreenplayReviewApplication['frame']>>,section:string,sliceDigest:string){return {kind:'screenplay-review-preview',tenantId:frame.loaded.key.tenantId,projectId:frame.loaded.key.projectId,candidateId:frame.loaded.key.candidateId,userId:frame.loaded.context.subject.userId,sessionId:frame.loaded.context.subject.sessionId,previewDigest:frame.summary.previewDigest,section,sliceDigest};}
  private previewBody(frame:Awaited<ReturnType<ScreenplayReviewApplication['frame']>>,sliceDigest:string){return {contractVersion:1 as const,tenantId:frame.loaded.key.tenantId,projectKey:frame.loaded.key.projectId,candidateId:frame.loaded.key.candidateId,previewDigest:frame.summary.previewDigest,sliceDigest};}
  async issues(input:Context&{command:unknown}){
    const query=capture(ScreenplayReviewIssuesQuerySchema,input.command),frame=await this.frame(input,query);
    if(frame.summary.previewDigest!==query.expectedPreviewDigest)throw new ProjectApplicationError('CONFLICT','screenplay review preview changed');
    const binding=this.binding(frame,'issues',frame.issueSliceDigest),start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(start>=frame.issues.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','screenplay review issue position');
    const rows=frame.issues.slice(start,start+(query.limit??20)).map((issue,index)=>({...editorialRow('issues',issue,start+index),issueId:issue.id,severity:issue.severity,detail:issue.detail}));
    return fitSharedRows(ScreenplayReviewIssuesPageSchema,rows,items=>({...this.previewBody(frame,frame.issueSliceDigest),total:frame.issues.length,items,nextCursor:start+items.length<frame.issues.length?encodeReadCursor(binding,{offset:start+items.length}):null}));
  }
  async previewValue(input:Context&{command:unknown}){
    const query=capture(ScreenplayReviewValueQuerySchema,input.command),frame=await this.frame(input,query);
    if(frame.summary.previewDigest!==query.expectedPreviewDigest)throw new ProjectApplicationError('CONFLICT','screenplay review preview changed');
    const row=query.section==='issues'?frame.issues[query.index]:query.index===0?frame.output:undefined,sliceDigest=query.section==='issues'?frame.issueSliceDigest:frame.outputSliceDigest;
    if(!row||!sliceDigest)throw new ProjectApplicationError('NOT_FOUND','screenplay review preview value');
    const value=editorialBytes(row);if(sliceDigest!==query.expectedSliceDigest||value.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','screenplay review value changed');
    const binding={...this.binding(frame,query.section,sliceDigest),index:query.index,digest:value.digest},offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(offset>=value.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','screenplay review byte offset');const end=Math.min(offset+(query.limit??65536),value.bytes.length);
    return captureProjectCommand(ScreenplayReviewValuePageSchema,{...this.previewBody(frame,sliceDigest),section:query.section,index:query.index,digest:value.digest,total:value.bytes.length,offset,data:value.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<value.bytes.length?encodeReadCursor(binding,{offset:end}):null},'screenplay review value response',983040);
  }
  async saveReview(input:Context&{command:unknown}){
    const command=capture(ScreenplayReviewCommandSchema,input.command),context=this.scope(input,true),store=this.store;
    if(!this.writingEnabled||!store?.review)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay review writing disabled');
    const draft=captureProjectCommand(ScreenplayDraftSchema,command.draft,'screenplay review draft',SCREENPLAY_DRAFT_BYTES),key={...context.scope,candidateId:command.candidateId},decision={candidateDigest:command.candidateDigest,draft,waivers:command.waivers};
    // Do not require a current preview here: the original transaction recovers its prior ACK before source freshness.
    const progress=await store.review(key,decision,context.host),review=progress.review;
    if(!review||progress.preparation.key.tenantId!==key.tenantId||progress.preparation.key.projectId!==key.projectId||progress.preparation.key.candidateId!==key.candidateId||progress.preparation.candidate.digest!==command.candidateDigest||review.candidateDigest!==command.candidateDigest||review.actorId!==context.subject.userId||review.output.scope.tenantId!==key.tenantId||review.output.scope.projectId!==key.projectId)fail('acknowledgement scope');
    const decisionDigest=hash({candidateDigest:review.candidateDigest,draft:review.output.draft,waivers:review.waivers});if(decisionDigest!==hash(decision))fail('acknowledgement exact command');
    return captureProjectCommand(ScreenplayReviewReceiptSchema,{contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,candidateId:key.candidateId,candidateDigest:review.candidateDigest,outputDigest:review.output.digest,draftDigest:hash(review.output.draft),decisionDigest,actorId:review.actorId,at:review.at,digest:review.digest,waiverCount:review.waivers.length,issueCount:review.output.issues.length,estimated:review.output.timing.total,record:editorialRow('review_record',review,0).record,sourceStatus:'historical_integrity',timingMeasured:false,nativeAdopted:false},'screenplay review acknowledgement',983040);
  }
}
