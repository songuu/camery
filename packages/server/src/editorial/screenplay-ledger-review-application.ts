import {permissionsFor} from '@camery/access';
import {z} from 'zod';
import {ScreenplayLedgerReviewSourceSchema,ScreenplayLedgerReviewContextSchema,ScreenplayLedgerReviewIssuesQuerySchema,ScreenplayLedgerReviewIssuesPageSchema,ScreenplayLedgerReviewValueQuerySchema,ScreenplayLedgerReviewRecordValueQuerySchema,ScreenplayLedgerReviewValuePageSchema,ScreenplayLedgerReviewCommandSchema,ScreenplayLedgerReviewReceiptSchema,SCREENPLAY_LEDGER_REVIEW_COMMAND_BYTES,SCREENPLAY_LEDGER_REVIEW_VALUE_REQUEST_BYTES} from '@camery/ir/screenplay-ledger-review';
import type {ScreenplayLedgerReviewCommand} from '@camery/ir/screenplay-ledger-review';
import type {ContinuityProgress} from '@camery/script/continuity/node';
import {ScreenplayLedgerApplication} from './screenplay-ledger-application.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandJson,projectCommandDigest} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';

interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,input:unknown,bytes=32768)=>captureProjectCommand(schema,input,'screenplay ledger review input',bytes);
const hash=(value:unknown)=>projectCommandDigest(value,67108864,'screenplay ledger review digest');
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
function bytes(value:unknown){const data=Buffer.from(projectCommandJson(value,67108864,'screenplay ledger review full value'),'utf8');return {data,reference:{encoding:'base64url-json-utf8' as const,digest:hash(value),byteLength:data.length}};}
const located=(value:{code:string;path:string})=>JSON.stringify([value.code,value.path]);
function fail(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','screenplay ledger review '+detail);}

/** Review the same native script-derived draft. Editable warning reasons cannot silently change script handoff semantics. */
export class ScreenplayLedgerReviewApplication extends ScreenplayLedgerApplication{
  reviewCapabilities(input:Context){const context=this.scope(input),enabled=!!(this.identities&&this.options?.continuity&&this.options.screenplayProofs);return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled,canReview:enabled&&this.options?.screenplayLedgerReviewEnabled===true&&!!this.options.continuity?.confirm&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:review')};}
  private identity(loaded:Awaited<ReturnType<ScreenplayLedgerReviewApplication['stored']>>){const r=loaded.receipt;return {contractVersion:1 as const,tenantId:r.tenantId,projectKey:r.projectKey,candidateId:r.candidateId,scriptCandidateId:r.scriptCandidateId,nativeProjectId:r.nativeProjectId,episodeId:r.episodeId,preparationDigest:r.preparationDigest,candidateDigest:r.candidateDigest,draftDigest:r.draftDigest};}
  private async loaded(input:Context,source:ScreenplayLedgerReviewCommand['source']){
    const saved=await this.stored(input,source),p=saved.progress.preparation,issues=p.candidate.issues,review=saved.progress.review,errorCount=issues.filter(row=>row.severity==='error').length,warnings=issues.filter(row=>row.severity==='warning'),requiredWaiverCount=new Set(warnings.map(located)).size;
    const reason=this.options?.screenplayLedgerReviewEnabled!==true?'writes_disabled':!this.options.continuity?.confirm?'writer_not_configured':!permissionsFor(saved.context.subject,this.tenantId,saved.context.scope.projectId).includes('candidate:review')?'role_read_only':!saved.progress.current?'source_changed':review!==null?'already_reviewed':errorCount?'unresolved_errors':requiredWaiverCount>2048?'too_many_warnings':'available';
    const values={draft:bytes(p.candidate.draft),ledger:bytes(p.candidate.ledger),issues:bytes({issues}),review:review?bytes(review):null};
    const body={...this.identity(saved),baseCurrentness:saved.progress.current?'current' as const:'changed' as const,priorReview:review?{status:review.status,actorId:review.actorId,at:review.at,digest:review.digest}:null,canReview:reason==='available',reason,issueCount:issues.length,errorCount,warningCount:warnings.length,requiredWaiverCount,sections:{draft:values.draft.reference,ledger:values.ledger.reference,issues:values.issues.reference,review:values.review?.reference??null},nativeAdoptionProof:'not_loaded' as const,humanHandoffConfirmed:false as const};
    return {saved,issues,values,header:capture(ScreenplayLedgerReviewContextSchema,{...body,contextDigest:hash(body)},983040)};
  }
  async context(input:Context&{command:unknown}){const query=capture(ScreenplayLedgerReviewSourceSchema,input.command);return (await this.loaded(input,query.source)).header;}
  private binding(loaded:Awaited<ReturnType<ScreenplayLedgerReviewApplication['loaded']>>){return {kind:'screenplay-ledger-review-context',scope:loaded.saved.context.scope,userId:loaded.saved.context.subject.userId,sessionId:loaded.saved.context.subject.sessionId,candidateId:loaded.header.candidateId,contextDigest:loaded.header.contextDigest};}
  async issues(input:Context&{command:unknown}){
    const query=capture(ScreenplayLedgerReviewIssuesQuerySchema,input.command),loaded=await this.loaded(input,query.source);if(loaded.header.contextDigest!==query.expectedContextDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger review context changed');
    const binding=this.binding(loaded),start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;if(start>=loaded.issues.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','screenplay ledger review issue position');
    const rows=loaded.issues.slice(start,start+(query.limit??20)).map((row,index)=>({...row,index:start+index}));
    return fitSharedRows(ScreenplayLedgerReviewIssuesPageSchema,rows,items=>({contractVersion:1,tenantId:loaded.header.tenantId,projectKey:loaded.header.projectKey,candidateId:loaded.header.candidateId,contextDigest:loaded.header.contextDigest,total:loaded.issues.length,items,nextCursor:start+items.length<loaded.issues.length?encodeReadCursor(binding,{offset:start+items.length}):null}));
  }
  private reviewValuePage(context:ReturnType<ScreenplayLedgerReviewApplication['scope']>,candidateId:string,ownerDigest:string,section:'draft'|'ledger'|'issues'|'review',value:ReturnType<typeof bytes>,query:{expectedDigest:string;cursor?:string|undefined;limit?:number|undefined}){
    if(value.reference.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger review full value changed');const binding={kind:'screenplay-ledger-review-value',scope:context.scope,userId:context.subject.userId,sessionId:context.subject.sessionId,candidateId,ownerDigest,section,digest:value.reference.digest},offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(offset>=value.data.length)throw new ProjectApplicationError('INVALID_INPUT','screenplay ledger review byte offset');const end=Math.min(offset+(query.limit??65536),value.data.length);
    return capture(ScreenplayLedgerReviewValuePageSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,candidateId,ownerDigest,section,digest:value.reference.digest,total:value.data.length,offset,data:value.data.subarray(offset,end).toString('base64url'),nextCursor:end<value.data.length?encodeReadCursor(binding,{offset:end}):null},983040);
  }
  async contextValue(input:Context&{command:unknown}){
    const query=capture(ScreenplayLedgerReviewValueQuerySchema,input.command),loaded=await this.loaded(input,query.source);if(loaded.header.contextDigest!==query.expectedContextDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger review context changed');const value=loaded.values[query.section];if(!value)throw new ProjectApplicationError('NOT_FOUND','screenplay ledger original review');return this.reviewValuePage(loaded.saved.context,loaded.header.candidateId,loaded.header.contextDigest,query.section,value,query);
  }
  private reviewReceipt(command:ScreenplayLedgerReviewCommand,saved:Awaited<ReturnType<ScreenplayLedgerReviewApplication['stored']>>,progress:ContinuityProgress){
    const p=progress.preparation,review=progress.review;if(!review||review.status!=='reviewed')throw new ProjectApplicationError('NOT_FOUND','screenplay ledger original human review');
    if(p.digest!==command.expectedPreparationDigest||p.digest!==saved.progress.preparation.digest||p.candidate.digest!==command.candidateDigest||review.candidateDigest!==command.candidateDigest||review.actorId!==saved.context.subject.userId||hash(review.output.draft)!==hash(p.candidate.draft)||hash(review.waivers)!==hash(command.waivers))fail('original review acknowledgement');
    const record=bytes(review),receipt=capture(ScreenplayLedgerReviewReceiptSchema,{...this.identity(saved),reviewDigest:review.digest,outputDigest:review.output.digest,decisionDigest:hash(command),actorId:review.actorId,at:review.at,waiverCount:review.waivers.length,issueCount:review.output.issues.length,baseCurrentness:progress.current?'current':'changed',record:record.reference,sourceStatus:'historical_integrity',nativeAdoptionProof:'not_loaded',humanHandoffConfirmed:false},983040);return {saved,record,receipt};
  }
  async saveReview(input:Context&{command:unknown}){
    const command=capture(ScreenplayLedgerReviewCommandSchema,input.command,SCREENPLAY_LEDGER_REVIEW_COMMAND_BYTES),authority=this.scope(input,'review'),store=this.options?.continuity;
    if(this.options?.screenplayLedgerReviewEnabled!==true||!store?.confirm)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay ledger human review writes disabled');
    // Historical preparation replay is allowed here. A new context/readiness check would prevent recovery of an old native ACK.
    const saved=await this.stored(input,command.source),p=saved.progress.preparation;if(p.digest!==command.expectedPreparationDigest||p.candidate.digest!==command.candidateDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger original review source');
    const progress=await store.confirm(p.key,{candidateDigest:command.candidateDigest,draft:p.candidate.draft,waivers:command.waivers},authority.ledgerHost);return this.reviewReceipt(command,saved,progress).receipt;
  }
  private async reviewed(input:Context,command:ScreenplayLedgerReviewCommand){const saved=await this.stored(input,command.source);return this.reviewReceipt(command,saved,saved.progress);}
  async reviewRecord(input:Context&{command:unknown}){return (await this.reviewed(input,capture(ScreenplayLedgerReviewCommandSchema,input.command,SCREENPLAY_LEDGER_REVIEW_COMMAND_BYTES))).receipt;}
  async reviewRecordValue(input:Context&{command:unknown}){const query=capture(ScreenplayLedgerReviewRecordValueQuerySchema,input.command,SCREENPLAY_LEDGER_REVIEW_VALUE_REQUEST_BYTES),command=capture(ScreenplayLedgerReviewCommandSchema,query.command,SCREENPLAY_LEDGER_REVIEW_COMMAND_BYTES),loaded=await this.reviewed(input,command);if(loaded.receipt.reviewDigest!==query.expectedReviewDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger review record changed');return this.reviewValuePage(loaded.saved.context,loaded.receipt.candidateId,loaded.receipt.reviewDigest,'review',loaded.record,query);}
}
