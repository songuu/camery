import {authorize,parseIdentity} from '@camery/access';
import {z} from 'zod';
import {TrendDigestSchema} from '@camery/ir/trends';
import type {TrendDigest} from '@camery/ir/trends';
import {TrendDataInboxQuerySchema,TrendDataInboxPageSchema,TrendDataInboxEntrySchema,TrendDataQuerySchema,TrendDataHeaderSchema,TrendDataPageQuerySchema,TrendDataPageSchema,TrendDataObservationQuerySchema,TrendDataObservationSchema,TrendDataValueQuerySchema,TrendDataValuePageSchema} from '@camery/ir/trend-data';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';
import {editorialBytes,editorialRow} from '../editorial/records.js';
import {intakeDigest} from '../intake/data.js';
import {trendDigest} from './data.js';
import type {TrendReaderOptions} from './reader-options.js';

interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'trend data request',32768);
const hash=(input:unknown)=>projectCommandDigest(input,67108864,'trend data digest');
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
const inboxPosition=TrendDataInboxEntrySchema.pick({generatedAt:true,digestId:true});
function fail(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','trend data '+operation);}
type Address={digestId:string;expectedRecordDigest:string};

export class TrendReaderApplication{
  constructor(private readonly tenantId:string,private readonly options?:TrendReaderOptions){if(options&&options.tenantId!==tenantId)throw new Error('Trend reader tenant mismatch');}
  private scope(input:Context){const subject=parseIdentity(input.subject),projectId=capture(TrendDataHeaderSchema.shape.projectKey,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');return {subject,tenantId:this.tenantId,projectId};}
  capabilities(input:Context){const scope=this.scope(input);return {contractVersion:1 as const,projectKey:scope.projectId,enabled:!!this.options,readOnly:true as const,rawObservations:!!this.options?.observations};}
  async inbox(input:Context&{command:unknown}){
    const query=capture(TrendDataInboxQuerySchema,input.command),scope=this.scope(input);if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend reader unavailable');
    const binding={kind:'trend-data-inbox',tenantId:scope.tenantId,projectId:scope.projectId,userId:scope.subject.userId,sessionId:scope.subject.sessionId},after=query.cursor?decodeReadCursor(binding,query.cursor,inboxPosition):undefined;
    const page=await this.options.digests.readInbox(scope.tenantId,query.limit??20,after);
    if(page.items.length>(query.limit??20)||page.nextCursor!==null&&page.items.length===0)fail('inbox cardinality');
    const items=page.items.map(item=>captureProjectCommand(TrendDataInboxEntrySchema,item,'trend inbox entry',16384)),last=items.at(-1);
    if(page.nextCursor&&(!last||page.nextCursor.digestId!==last.digestId||page.nextCursor.generatedAt!==last.generatedAt))fail('inbox continuation');
    return captureProjectCommand(TrendDataInboxPageSchema,{contractVersion:1,tenantId:scope.tenantId,projectKey:scope.projectId,items,nextCursor:page.nextCursor?encodeReadCursor(binding,page.nextCursor):null,scope:'tenant_shared_digest',readOnly:true},'trend inbox response',983040);
  }
  private async load(input:Context,digestId:string){
    const scope=this.scope(input);if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend reader unavailable');
    const stored=await this.options.digests.readDigest(scope.tenantId,digestId);if(!stored)throw new ProjectApplicationError('NOT_FOUND','stored daily digest');
    const record=captureProjectCommand(TrendDigestSchema,stored,'stored trend digest',67108864);if(record.tenantId!==scope.tenantId||record.digestId!==digestId)fail('stored digest scope');
    return {scope,record,recordDigest:trendDigest(record)};
  }
  private async fixed(input:Context,address:Address){const loaded=await this.load(input,address.digestId);if(loaded.recordDigest!==address.expectedRecordDigest)throw new ProjectApplicationError('CONFLICT','stored trend digest changed');return loaded;}
  async header(input:Context&{command:unknown}){
    const query=capture(TrendDataQuerySchema,input.command),loaded=await this.load(input,query.digestId),record=loaded.record;
    return captureProjectCommand(TrendDataHeaderSchema,{contractVersion:1,tenantId:loaded.scope.tenantId,projectKey:loaded.scope.projectId,digestId:record.digestId,recordDigest:loaded.recordDigest,date:record.date,configVersion:record.configVersion,configHash:record.configHash,generatedAt:record.generatedAt,windowStart:record.windowStart,windowEnd:record.windowEnd,coverage:record.coverage,counts:{groups:record.groups.length,items:record.groups.reduce((sum,group)=>sum+group.items.length,0),notices:record.notices.length,collectors:record.collectors.length},scope:'tenant_shared_digest',sourceStatus:'stored_daily_snapshot',schedulerStatus:'not_loaded',observationDetail:this.options?.observations?'available':'not_configured',healthAsOf:record.generatedAt},'trend header response',983040);
  }
  private async slice(input:Context,query:Address&{section:'groups'|'items'|'notices'|'collectors'|'record';groupIndex?:number|undefined}){
    const loaded=await this.fixed(input,query),record=loaded.record;let rows:readonly unknown[];
    if(query.section==='groups')rows=record.groups.map((group,index)=>({groupIndex:index,platform:group.platform,list:group.list,period:group.period,scope:group.scope,itemCount:group.items.length}));
    else if(query.section==='items'){const group=record.groups[query.groupIndex!];if(!group)throw new ProjectApplicationError('NOT_FOUND','stored digest group');rows=group.items;}
    else if(query.section==='notices')rows=record.notices;
    else if(query.section==='collectors')rows=record.collectors;
    else rows=[record];
    const address={section:query.section,groupIndex:query.groupIndex??null},sliceDigest=hash({recordDigest:loaded.recordDigest,address,rows}),binding={kind:'trend-data-page',tenantId:loaded.scope.tenantId,projectId:loaded.scope.projectId,userId:loaded.scope.subject.userId,sessionId:loaded.scope.subject.sessionId,digestId:record.digestId,recordDigest:loaded.recordDigest,address,sliceDigest};
    return {loaded,rows,address,sliceDigest,binding};
  }
  private body(loaded:Awaited<ReturnType<TrendReaderApplication['load']>>){return {contractVersion:1 as const,tenantId:loaded.scope.tenantId,projectKey:loaded.scope.projectId,digestId:loaded.record.digestId,recordDigest:loaded.recordDigest};}
  async page(input:Context&{command:unknown}){
    const query=capture(TrendDataPageQuerySchema,input.command),slice=await this.slice(input,query),start=query.cursor?decodeReadCursor(slice.binding,query.cursor,position).offset:0;
    if(start>=slice.rows.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','trend page position');
    const rows=slice.rows.slice(start,start+(query.limit??20)).map((row,index)=>{
      const item=query.section==='items'?row as TrendDigest['groups'][number]['items'][number]:null;
      return {...editorialRow(query.section,row,start+index),observation:item?{signalId:item.signalId,itemId:item.itemId,collectorId:item.collectorId,receivedAt:item.receivedAt,sourceAt:item.sourceAt,title:item.record.title,url:item.record.url}:null};
    });
    return fitSharedRows(TrendDataPageSchema,rows,items=>({...this.body(slice.loaded),...slice.address,sliceDigest:slice.sliceDigest,total:slice.rows.length,items,nextCursor:start+items.length<slice.rows.length?encodeReadCursor(slice.binding,{offset:start+items.length}):null}));
  }
  private async raw(input:Context,query:Address&{groupIndex:number;signalId:string}){
    const loaded=await this.fixed(input,query),group=loaded.record.groups[query.groupIndex],item=group?.items.find(item=>item.signalId===query.signalId);
    if(!item)throw new ProjectApplicationError('NOT_FOUND','observation outside selected digest group');
    const reader=this.options?.observations;if(!reader)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','raw observations unavailable');
    // Resolve only a real selected signal. The caller cannot use this reader to enumerate unrelated raw intake rows.
    const record=await reader.readObservation(loaded.scope.tenantId,item.signalId);if(!record)throw new ProjectApplicationError('NOT_FOUND','original digest observation');
    if(record.tenantId!==loaded.scope.tenantId||record.signalId!==item.signalId||record.itemId!==item.itemId||record.collectorId!==item.collectorId||record.receivedAt!==item.receivedAt||intakeDigest(record.record)!==intakeDigest(item.record))fail('original digest observation binding');
    const observationDigest=intakeDigest(record),sliceDigest=hash({recordDigest:loaded.recordDigest,groupIndex:query.groupIndex,signalId:item.signalId,observationDigest}),binding={kind:'trend-data-observation',tenantId:loaded.scope.tenantId,projectId:loaded.scope.projectId,userId:loaded.scope.subject.userId,sessionId:loaded.scope.subject.sessionId,digestId:loaded.record.digestId,recordDigest:loaded.recordDigest,groupIndex:query.groupIndex,signalId:item.signalId,sliceDigest};
    return {loaded,item,record,observationDigest,sliceDigest,binding};
  }
  async observation(input:Context&{command:unknown}){
    const query=capture(TrendDataObservationQuerySchema,input.command),raw=await this.raw(input,query);
    return captureProjectCommand(TrendDataObservationSchema,{...this.body(raw.loaded),groupIndex:query.groupIndex,signalId:raw.item.signalId,itemId:raw.item.itemId,collectorId:raw.item.collectorId,sourceAt:raw.item.sourceAt,collectedAt:raw.record.record.collectedAt,receivedAt:raw.record.receivedAt,observationDigest:raw.observationDigest,sliceDigest:raw.sliceDigest,record:editorialRow('observation',raw.record,0).record,sourceStatus:'stored_intake_observation'},'trend observation response',983040);
  }
  async value(input:Context&{command:unknown}){
    const query=capture(TrendDataValueQuerySchema,input.command);
    let row:unknown,loaded:Awaited<ReturnType<TrendReaderApplication['load']>>,sliceDigest:string,binding:unknown;
    if(query.section==='observation'){
      const raw=await this.raw(input,{digestId:query.digestId,expectedRecordDigest:query.expectedRecordDigest,groupIndex:query.groupIndex!,signalId:query.signalId!});row=raw.record;loaded=raw.loaded;sliceDigest=raw.sliceDigest;binding=raw.binding;
    }else{
      const slice=await this.slice(input,{digestId:query.digestId,expectedRecordDigest:query.expectedRecordDigest,section:query.section,...(query.groupIndex!==undefined?{groupIndex:query.groupIndex}:{})});row=slice.rows[query.index];loaded=slice.loaded;sliceDigest=slice.sliceDigest;binding=slice.binding;
    }
    if(row===undefined)throw new ProjectApplicationError('NOT_FOUND','trend data row');const value=editorialBytes(row);
    if(sliceDigest!==query.expectedSliceDigest||value.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','trend value changed');
    const valueBinding={binding,index:query.index,digest:value.digest},offset=query.cursor?decodeReadCursor(valueBinding,query.cursor,position).offset:0;if(offset>=value.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','trend value offset');
    const end=Math.min(offset+(query.limit??65536),value.bytes.length);
    return captureProjectCommand(TrendDataValuePageSchema,{...this.body(loaded),section:query.section,groupIndex:query.groupIndex??null,signalId:query.signalId??null,sliceDigest,index:query.index,digest:value.digest,total:value.bytes.length,offset,data:value.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<value.bytes.length?encodeReadCursor(valueBinding,{offset:end}):null},'trend value response',983040);
  }
}
