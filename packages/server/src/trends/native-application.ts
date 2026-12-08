import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {NativeTrendAnalyzeSchema,NativeTrendListQuerySchema,NativeTrendTextQuerySchema} from '@camery/ir/native-trend-source';
import type {NativeTrendSelector} from '@camery/ir/native-trend-source';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {TrendsError} from './contracts.js';
import type {TrendDigestStore} from './contracts.js';
import {trendInstant,trendSnapshot} from './data.js';
import {listNativeTrendSources,readNativeTrendSource,NativeTrendSourceError} from './native-source.js';
import type {NativeTrendText} from './native-source.js';
import {selectNativeTrendFragment,analyzeNativeTrendSelection} from './native-analysis.js';

interface HostContext{projectId:string;subjectId:string}
interface Options{tenantId:string;identities:Pick<ProjectApplicationOptions['identities'],'resolveProject'>;reads:ProjectApplicationOptions['reads'];trends:Pick<TrendDigestStore,'differentiateBatch'>;now?:()=>string}
const Host=z.strictObject({projectId:IntakeIdSchema,subjectId:IntakeIdSchema});
const Position=z.strictObject({index:z.number().int().min(0).max(20_000)});
function capture<S extends z.ZodType>(schema:S,value:unknown):z.infer<S>{const parsed=schema.safeParse(trendSnapshot(value));if(!parsed.success)throw new TrendsError('INVALID_INPUT','native trend command');return parsed.data;}
function source<T>(operation:()=>T):T{try{return operation();}catch(error){if(error instanceof NativeTrendSourceError)throw new TrendsError(error.code,error.operation);throw error;}}

/** Reads actual adopted native fields. A later public transport must supply a resolved, authorized host context. */
export class NativeTrendApplication{
  constructor(private readonly options:Options){}
  private async context(input:HostContext){
    const host=capture(Host,input),tenantId=capture(IntakeIdSchema,this.options.tenantId),mapped=await this.options.identities.resolveProject({tenantId,projectId:host.projectId});
    if(mapped.tenantId!==tenantId||mapped.projectId!==host.projectId)throw new TrendsError('STORAGE_FAILED','native trend project mapping');
    return {...host,tenantId,target:{...mapped.versionKey}};
  }
  private async current(context:Awaited<ReturnType<NativeTrendApplication['context']>>){
    const current=await this.options.reads.head(context.target);if(!current)throw new TrendsError('NOT_FOUND','native trend project');
    if(current.head.project.id!==context.target.projectId)throw new TrendsError('STORAGE_FAILED','native trend project identity');return current;
  }
  private expectation(current:{head:{revision:{number:number}};writeVersion:number},command:{expectedSnapshotRevision:number;expectedWriteVersion:number}){
    if(current.head.revision.number!==command.expectedSnapshotRevision||current.writeVersion!==command.expectedWriteVersion)throw new TrendsError('SOURCE_CHANGED','native trend source snapshot');
  }
  private proof(context:Awaited<ReturnType<NativeTrendApplication['context']>>,current:Awaited<ReturnType<NativeTrendApplication['current']>>){return {kind:'native_head' as const,projectKey:context.projectId,projectId:current.head.project.id,packageId:current.head.package_id,schemaVersion:current.head.schema_version,snapshotRevision:current.head.revision.number,writeVersion:current.writeVersion};}
  async list(input:HostContext,command:unknown){
    const query=capture(NativeTrendListQuerySchema,command),context=await this.context(input),current=await this.current(context);this.expectation(current,query);
    const proof=this.proof(context,current),items=source(()=>listNativeTrendSources(current.head,{stage:query.stage,...(query.episodeId?{episodeId:query.episodeId}:{})})),binding={kind:'native-trend-source-list',tenantId:context.tenantId,subjectId:context.subjectId,source:proof,stage:query.stage,episodeId:query.episodeId??null};
    let start=0;
    if(query.cursor){try{start=decodeReadCursor(binding,query.cursor,Position).index;}catch{throw new TrendsError('INVALID_INPUT','native trend source cursor');}}
    if(start>items.length)throw new TrendsError('INVALID_INPUT','native trend source cursor');const page=items.slice(start,start+query.limit),next=start+page.length;
    return {contractVersion:1 as const,source:proof,items:page,total:items.length,nextCursor:next<items.length?encodeReadCursor(binding,{index:next}):null};
  }
  async text(input:HostContext,command:unknown){
    const query=capture(NativeTrendTextQuerySchema,command),context=await this.context(input),current=await this.current(context);this.expectation(current,query);
    return {contractVersion:1 as const,source:this.proof(context,current),selection:source(()=>readNativeTrendSource(current.head,query.selector,query.start,query.end))};
  }
  private async sourceState(context:Awaited<ReturnType<NativeTrendApplication['context']>>,selector:NativeTrendSelector,selected:NativeTrendText,packageId:string){
    type State='current'|'changed'|'deleted'|'unavailable';let sourceState:State='unavailable',currentSnapshotRevision:number|null=null,currentWriteVersion:number|null=null;
    try{
      const current=await this.current(context);currentSnapshotRevision=current.head.revision.number;currentWriteVersion=current.writeVersion;
      if(current.head.package_id!==packageId)sourceState='changed';
      else{const reread=readNativeTrendSource(current.head,selector,selected.start,selected.end);sourceState=reread.text===selected.text&&reread.textLength===selected.textLength&&reread.episodeId===selected.episodeId&&reread.voiceKind===selected.voiceKind?'current':'changed';}
    }catch(error){if(error instanceof NativeTrendSourceError){if(error.code==='NOT_FOUND')sourceState='deleted';else if(error.code==='SOURCE_CHANGED')sourceState='changed';}}
    return {sourceState,currentSnapshotRevision,currentWriteVersion};
  }
  async analyze(input:HostContext,command:unknown){
    const query=capture(NativeTrendAnalyzeSchema,command),context=await this.context(input),current=await this.current(context);this.expectation(current,query);
    const proof=this.proof(context,current),selected=selectNativeTrendFragment(current.head,query),asOf=trendInstant(this.options.now?.()??new Date().toISOString()),report=await analyzeNativeTrendSelection(this.options.trends,context.tenantId,query,selected,asOf);
    const freshness=await this.sourceState(context,query.selector,selected,proof.packageId);
    return {contractVersion:1 as const,kind:'native_trend_differentiation' as const,source:{...proof,selector:query.selector,range:{start:selected.start,end:selected.end},textLength:selected.textLength,episodeId:selected.episodeId,voiceKind:selected.voiceKind},...freshness,...report,humanDecision:'pending' as const};
  }
}
