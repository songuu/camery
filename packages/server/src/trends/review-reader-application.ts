import {authorize,parseIdentity} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewReportSchema} from '@camery/ir/trend-review';
import type {TrendReviewReport} from '@camery/ir/trend-review';
import {TrendReviewExportSchema} from '@camery/ir/trend-review-files';
import {TrendArchiveQuerySchema,TrendArchiveHeaderSchema,TrendArchivePageQuerySchema,TrendArchivePageSchema,TrendArchiveObservationQuerySchema,TrendArchiveObservationSchema,TrendArchiveValueQuerySchema,TrendArchiveValuePageSchema,TREND_ARCHIVE_EXPORT_BYTES} from '@camery/ir/trend-archive';
import type {TrendArchivePageQuery} from '@camery/ir/trend-archive';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';
import {editorialBytes,editorialRow} from '../editorial/records.js';
import {intakeDigest} from '../intake/data.js';
import {trendDigest} from './data.js';
import {archivedTrendReviewMetadata} from './review-archive.js';
import type {TrendReaderOptions} from './reader-options.js';

interface Context{subject:unknown;projectId:string}
type Address={taskId:string;reportId:string;expectedReportDigest:string};
type PageAddress=Pick<TrendArchivePageQuery,'taskId'|'reportId'|'expectedReportDigest'|'section'|'mechanismIndex'|'matchIndex'>;
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'trend archive request',32768);
const hash=(input:unknown)=>projectCommandDigest(input,TREND_ARCHIVE_EXPORT_BYTES,'trend archive digest');
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
function fail(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','trend archive '+operation);}
function literalPositions(text:string,literal:string){const result:Array<{start:number;end:number}>=[];for(let start=text.indexOf(literal);start!==-1;start=text.indexOf(literal,start+1))result.push({start,end:start+literal.length});return result;}

/** Owner/task-scoped historical rule reports only; opening evidence is not a new analysis or human decision. */
export class TrendArchiveApplication{
  constructor(private readonly tenantId:string,private readonly options?:TrendReaderOptions){if(options&&options.tenantId!==tenantId)throw new Error('Trend archive tenant mismatch');}
  private scope(input:Context){const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');return {tenantId:this.tenantId,projectId,subject};}
  capabilities(input:Context){const scope=this.scope(input);return {contractVersion:1 as const,projectKey:scope.projectId,enabled:!!this.options?.archive,readOnly:true as const,ownerScoped:true as const,rawObservations:!!this.options?.archive&&!!this.options.observations};}
  private async load(input:Context,query:{taskId:string;reportId:string}){
    const context=this.scope(input),scope={tenantId:context.tenantId,projectId:context.projectId,taskId:query.taskId,subjectId:context.subject.userId},archive=this.options?.archive;
    if(!archive)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend archive unavailable');
    const value=await archive.read(scope,query.reportId);if(!value)throw new ProjectApplicationError('NOT_FOUND','owner task trend archive');
    const report=captureProjectCommand(TrendReviewReportSchema,value.report,'stored trend analysis',67108864);
    if(value.reportId!==query.reportId||report.source.projectKey!==scope.projectId||trendDigest(report)!==value.reportDigest)fail('stored report binding');
    return {context,scope,value,report};
  }
  private async fixed(input:Context,query:Address){const loaded=await this.load(input,query);if(loaded.value.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','trend archive report changed');return loaded;}
  private body(loaded:Awaited<ReturnType<TrendArchiveApplication['load']>>){return {contractVersion:1 as const,tenantId:loaded.scope.tenantId,projectKey:loaded.scope.projectId,subjectId:loaded.scope.subjectId,taskId:loaded.scope.taskId,reportId:loaded.value.reportId,reportDigest:loaded.value.reportDigest};}
  async header(input:Context&{command:unknown}){
    const query=capture(TrendArchiveQuerySchema,input.command),loaded=await this.load(input,query),report=loaded.report,meta=archivedTrendReviewMetadata(loaded.value);
    return captureProjectCommand(TrendArchiveHeaderSchema,{...this.body(loaded),requestDigest:loaded.value.requestDigest,createdAt:loaded.value.createdAt,source:report.source,selectedText:report.results[0]!.segment.text,capturedSourceState:meta.capturedSourceState,capturedSnapshotRevision:report.currentSnapshotRevision,capturedWriteVersion:report.currentWriteVersion,capturedPreviewRevision:report.kind==='candidate_trend_differentiation'?report.currentPreviewRevision:null,analysis:{configVersion:report.analysis.configVersion,configHash:report.analysis.configHash,asOf:report.analysis.asOf,windowStart:report.analysis.windowStart,evidenceHash:report.analysis.evidenceHash,observationCount:report.analysis.coverage.observationCount,collectorCount:report.analysis.coverage.collectorIds.length,platformCount:report.analysis.coverage.platforms.length},mechanisms:report.results.map((result,index)=>({index,mechanism:result.segment.mechanism,status:result.status,distinctItemCount:result.distinctItemCount,minDistinctItems:result.minDistinctItems,matchCount:result.matches.length,segmentOccurrenceCount:result.segmentPositions.length,sourceOccurrenceCount:result.sourcePositions.length})),sourceStatus:'archived_analysis',currentSourceProof:'not_loaded',humanDecision:report.humanDecision,observationDetail:this.options?.observations?'available':'not_configured'},'trend archive header',983040);
  }
  private async slice(input:Context,query:PageAddress){
    const loaded=await this.fixed(input,query),report=loaded.report,mechanism=query.mechanismIndex===undefined?undefined:report.results[query.mechanismIndex];
    if(query.mechanismIndex!==undefined&&!mechanism)throw new ProjectApplicationError('NOT_FOUND','archived mechanism');
    const match=query.matchIndex===undefined?undefined:mechanism?.matches[query.matchIndex];if(query.matchIndex!==undefined&&!match)throw new ProjectApplicationError('NOT_FOUND','archived match');
    let rows:readonly unknown[];
    if(query.section==='mechanisms')rows=report.results.map((result,index)=>({index,mechanism:result.segment.mechanism,status:result.status,distinctItemCount:result.distinctItemCount,minDistinctItems:result.minDistinctItems,matchCount:result.matches.length,sourceOccurrenceCount:result.sourcePositions.length,evidenceNote:result.evidenceNote,suggestions:result.suggestions,mechanismsToAvoid:result.mechanismsToAvoid}));
    else if(query.section==='segment')rows=[mechanism!.segment];
    else if(query.section==='matches')rows=mechanism!.matches;
    else if(query.section==='source_positions')rows=mechanism!.sourcePositions;
    else if(query.section==='segment_positions')rows=mechanism!.segmentPositions;
    else if(query.section==='match_positions')rows=match!.positions;
    else if(query.section==='coverage')rows=[report.analysis.coverage];
    else rows=[captureProjectCommand(TrendReviewExportSchema,{schema:'camery.trend-review-export/v1',...loaded.scope,reportId:loaded.value.reportId,requestDigest:loaded.value.requestDigest,reportDigest:loaded.value.reportDigest,createdAt:loaded.value.createdAt,report},'complete trend archive export',TREND_ARCHIVE_EXPORT_BYTES)];
    const address={section:query.section,mechanismIndex:query.mechanismIndex??null,matchIndex:query.matchIndex??null},sliceDigest=hash({reportDigest:loaded.value.reportDigest,address,rows}),binding={kind:'trend-review-archive',...loaded.scope,sessionId:loaded.context.subject.sessionId,reportDigest:loaded.value.reportDigest,address,sliceDigest};
    return {loaded,rows,address,sliceDigest,binding};
  }
  async page(input:Context&{command:unknown}){
    const query=capture(TrendArchivePageQuerySchema,input.command),slice=await this.slice(input,query),start=query.cursor?decodeReadCursor(slice.binding,query.cursor,position).offset:0;
    if(start>=slice.rows.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','archive page position');
    const rows=slice.rows.slice(start,start+(query.limit??20)).map((row,index)=>{const match=query.section==='matches'?row as TrendReviewReport['results'][number]['matches'][number]:null;return {...editorialRow(query.section,row,start+index),match:match?{signalId:match.signalId,itemId:match.itemId,collectorId:match.collectorId,platform:match.platform,url:match.url,collectedAt:match.collectedAt,publishedAt:match.publishedAt,receivedAt:match.receivedAt,field:match.field,positionCount:match.positions.length}:null};});
    return fitSharedRows(TrendArchivePageSchema,rows,items=>({...this.body(slice.loaded),...slice.address,sliceDigest:slice.sliceDigest,total:slice.rows.length,items,nextCursor:start+items.length<slice.rows.length?encodeReadCursor(slice.binding,{offset:start+items.length}):null}));
  }
  private async raw(input:Context,query:Address&{mechanismIndex:number;matchIndex:number}){
    const loaded=await this.fixed(input,query),mechanism=loaded.report.results[query.mechanismIndex],match=mechanism?.matches[query.matchIndex];
    if(!mechanism||!match)throw new ProjectApplicationError('NOT_FOUND','archive observation address');
    const reader=this.options?.observations;if(!reader)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','archive observations unavailable');
    const record=await reader.readObservation(loaded.scope.tenantId,match.signalId);if(!record)throw new ProjectApplicationError('NOT_FOUND','archived original observation');
    if(record.tenantId!==loaded.scope.tenantId||record.signalId!==match.signalId||record.itemId!==match.itemId||record.collectorId!==match.collectorId||record.receivedAt!==match.receivedAt||record.record.platform!==match.platform||record.record.url!==match.url||record.record.collectedAt!==match.collectedAt||record.record.publishedAt!==match.publishedAt)fail('original match identity');
    const fieldText=record.record[match.field],positions=literalPositions(fieldText,mechanism.segment.mechanism);
    if(positions.length!==match.positions.length||positions.some((position,index)=>position.start!==match.positions[index]!.start||position.end!==match.positions[index]!.end))fail('literal observation positions');
    const observationDigest=intakeDigest(record),sliceDigest=hash({reportDigest:loaded.value.reportDigest,mechanismIndex:query.mechanismIndex,matchIndex:query.matchIndex,observationDigest}),binding={kind:'trend-archive-observation',...loaded.scope,sessionId:loaded.context.subject.sessionId,reportDigest:loaded.value.reportDigest,mechanismIndex:query.mechanismIndex,matchIndex:query.matchIndex,sliceDigest};
    return {loaded,mechanism,match,record,fieldText,positions,observationDigest,sliceDigest,binding};
  }
  async observation(input:Context&{command:unknown}){
    const query=capture(TrendArchiveObservationQuerySchema,input.command),raw=await this.raw(input,query);
    return captureProjectCommand(TrendArchiveObservationSchema,{...this.body(raw.loaded),mechanismIndex:query.mechanismIndex,matchIndex:query.matchIndex,signalId:raw.match.signalId,itemId:raw.match.itemId,collectorId:raw.match.collectorId,field:raw.match.field,fieldText:raw.fieldText,mechanism:raw.mechanism.segment.mechanism,positions:raw.positions,observationDigest:raw.observationDigest,sliceDigest:raw.sliceDigest,record:editorialRow('observation',raw.record,0).record,sourceStatus:'stored_intake_observation'},'archive observation response',983040);
  }
  async value(input:Context&{command:unknown}){
    const query=capture(TrendArchiveValueQuerySchema,input.command);
    let row:unknown,loaded:Awaited<ReturnType<TrendArchiveApplication['load']>>,sliceDigest:string,binding:unknown;
    if(query.section==='observation'){
      const raw=await this.raw(input,{taskId:query.taskId,reportId:query.reportId,expectedReportDigest:query.expectedReportDigest,mechanismIndex:query.mechanismIndex!,matchIndex:query.matchIndex!});row=raw.record;loaded=raw.loaded;sliceDigest=raw.sliceDigest;binding=raw.binding;
    }else{
      const slice=await this.slice(input,{taskId:query.taskId,reportId:query.reportId,expectedReportDigest:query.expectedReportDigest,section:query.section,...(query.mechanismIndex!==undefined?{mechanismIndex:query.mechanismIndex}:{}),...(query.matchIndex!==undefined?{matchIndex:query.matchIndex}:{})});row=slice.rows[query.index];loaded=slice.loaded;sliceDigest=slice.sliceDigest;binding=slice.binding;
    }
    if(row===undefined)throw new ProjectApplicationError('NOT_FOUND','archive value row');const value=editorialBytes(row);
    if(sliceDigest!==query.expectedSliceDigest||value.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','archive value changed');
    const valueBinding={binding,index:query.index,digest:value.digest},offset=query.cursor?decodeReadCursor(valueBinding,query.cursor,position).offset:0;
    if(offset>=value.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','archive value offset');const end=Math.min(offset+(query.limit??65536),value.bytes.length);
    return captureProjectCommand(TrendArchiveValuePageSchema,{...this.body(loaded),section:query.section,mechanismIndex:query.mechanismIndex??null,matchIndex:query.matchIndex??null,sliceDigest,index:query.index,digest:value.digest,total:value.bytes.length,offset,data:value.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<value.bytes.length?encodeReadCursor(valueBinding,{offset:end}):null},'archive value response',983040);
  }
}
