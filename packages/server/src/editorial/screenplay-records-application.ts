import {authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {ScreenplayRecordsQuerySchema,ScreenplayRecordsHeaderSchema,ScreenplayRecordsAddressSchema,ScreenplayRecordsPageQuerySchema,ScreenplayRecordsPageSchema,ScreenplayRecordsValueQuerySchema,ScreenplayRecordsValuePageSchema} from '@camery/ir/screenplay-records';
import type {ScreenplayRecordsQuery,ScreenplayRecordsAddress} from '@camery/ir/screenplay-records';
import type {PostgresScreenplayStore,ScreenplayHost} from '@camery/script/screenplay/node';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {editorialBytes,editorialRow} from './records.js';

interface Context{subject:unknown;projectId:string}
export type ScreenplayRecordsStore=Pick<PostgresScreenplayStore,'read'>&Partial<Pick<PostgresScreenplayStore,'review'>>;
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'screenplay records request',32768);
const hash=(input:unknown)=>projectCommandDigest(input,67108864,'screenplay records digest');
function fail(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','screenplay records '+operation);}

/** Read original configured estimates and text. These records cannot establish current native adoption. */
export class ScreenplayRecordsApplication{
  constructor(protected readonly tenantId:string,protected readonly store?:ScreenplayRecordsStore,protected readonly writingEnabled=false){}
  protected scope(input:Context,review=false){
    const subject=parseIdentity(input.subject),projectId=capture(ScreenplayRecordsHeaderSchema.shape.projectKey,input.projectId);authorize(subject,this.tenantId,projectId,review?'candidate:review':'project:read');
    const scope={tenantId:this.tenantId,projectId},host:ScreenplayHost={actor:{kind:'human',id:subject.userId},scope,at:new Date().toISOString(),authorize:request=>(request.action==='screenplay:read'||review&&request.action==='screenplay:review')&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};
    return {subject,scope,host};
  }
  capabilities(input:Context){const context=this.scope(input),canReviewScreenplay=this.writingEnabled&&!!this.store?.review&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:review');return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled:!!this.store,readOnly:!canReviewScreenplay,canReviewScreenplay};}
  protected async load(input:Context,query:ScreenplayRecordsQuery){
    const context=this.scope(input);if(!this.store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay records unavailable');
    const key={...context.scope,candidateId:query.candidateId},progress=await this.store.read(key,context.host),p=progress.preparation;
    if(p.key.tenantId!==key.tenantId||p.key.projectId!==key.projectId||p.key.candidateId!==key.candidateId||p.candidate.scope.tenantId!==key.tenantId||p.candidate.scope.projectId!==key.projectId)fail('source scope');
    if(query.variant==='reviewed'&&!progress.review)throw new ProjectApplicationError('NOT_FOUND','stored screenplay review');
    const output=query.variant==='reviewed'?progress.review!.output:p.candidate,episode=p.context.episode,timing=output.timing;
    if(output.scope.tenantId!==key.tenantId||output.scope.projectId!==key.projectId||output.contextDigest!==p.source.contextDigest||output.draft.episodeId!==episode.id||timing.episodeId!==episode.id||output.lineBook.episodeId!==episode.id||output.lineBook.lineCount!==output.lineBook.order.length)fail('output source binding');
    const reportDigest=hash({key,variant:query.variant,preparationDigest:p.digest,candidateDigest:p.candidate.digest,outputDigest:output.digest,reviewDigest:progress.review?.digest??null,current:progress.current});
    const sections=['speech_profile','timing_scenes','timing_beats','timing_lines','line_book','draft_scenes','draft_beats','issues','output_record',...(query.variant==='reviewed'?['review_waivers','review_record']:[])];
    const header=captureProjectCommand(ScreenplayRecordsHeaderSchema,{contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,...query,draftTitle:output.draft.title,preparationDigest:p.digest,candidateDigest:p.candidate.digest,outputDigest:output.digest,contextDigest:p.source.contextDigest,reportDigest,nativeProjectId:p.source.native.target.projectId,sourceSnapshotRevision:p.source.native.snapshotRevision,sourcePackageDigest:p.source.native.packageDigest,episode:{id:episode.id,number:episode.number,title:episode.title,targetSeconds:episode.targetSeconds},speechProfile:{id:p.context.rules.speech.id,version:p.context.rules.speech.version},estimated:timing.total,basis:timing.basis,timingMeasured:false,sourceStatus:'historical_integrity',baseCurrentness:progress.current?'current':'changed',nativeAdoptionProof:'not_loaded',handoffProof:'not_loaded',createdAt:p.createdAt,review:progress.review?{actorId:progress.review.actorId,at:progress.review.at,digest:progress.review.digest}:null,counts:{scenes:output.draft.scenes.length,beats:output.draft.scenes.reduce((sum,scene)=>sum+scene.beats.length,0),lines:output.lineBook.lineCount,issues:output.issues.length,waivers:query.variant==='reviewed'?progress.review!.waivers.length:0},sections},'screenplay records header',983040);
    return {context,key,progress,output,header};
  }
  async header(input:Context&{command:unknown}){return (await this.load(input,capture(ScreenplayRecordsQuerySchema,input.command))).header;}
  private async slice(input:Context,query:ScreenplayRecordsAddress){
    const loaded=await this.load(input,{candidateId:query.candidateId,variant:query.variant});if(loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','screenplay records changed');
    if(!loaded.header.sections.includes(query.section))throw new ProjectApplicationError('INVALID_INPUT','screenplay records section');
    const output=loaded.output,scene=query.sceneId===undefined?undefined:output.draft.scenes.find(row=>row.id===query.sceneId);
    if(query.sceneId!==undefined&&!scene)throw new ProjectApplicationError('NOT_FOUND','screenplay scene');
    const beat=query.beatId===undefined?undefined:scene?.beats.find(row=>row.id===query.beatId);
    if(query.beatId!==undefined&&!beat)throw new ProjectApplicationError('NOT_FOUND','screenplay beat');
    if(query.speakerId!==undefined&&!loaded.progress.preparation.context.characters.some(row=>row.id===query.speakerId))throw new ProjectApplicationError('NOT_FOUND','screenplay speaker');
    let rows:readonly unknown[];
    if(query.section==='output_record')rows=[output];
    else if(query.section==='review_record')rows=[loaded.progress.review!];
    else if(query.section==='speech_profile')rows=[loaded.progress.preparation.context.rules.speech];
    else if(query.section==='draft_scenes')rows=output.draft.scenes;
    else if(query.section==='draft_beats')rows=scene!.beats;
    else if(query.section==='issues')rows=output.issues;
    else if(query.section==='review_waivers')rows=loaded.progress.review!.waivers;
    else if(query.section==='timing_scenes')rows=output.timing.scenes.map(row=>({sceneId:row.sceneId,total:row.total,beatCount:row.beats.length}));
    else if(query.section==='timing_beats'||query.section==='timing_lines'){
      const timingScene=output.timing.scenes.find(row=>row.sceneId===scene!.id);if(!timingScene)fail('timing scene binding');
      if(query.section==='timing_beats')rows=timingScene.beats;
      else{const timingBeat=timingScene.beats.find(row=>row.beatId===beat!.id);if(!timingBeat)fail('timing beat binding');rows=timingBeat.lines;}
    }else{
      const lines=new Map<string,Record<string,unknown>>();
      for(const speaker of output.lineBook.speakers)for(const line of speaker.lines){if(lines.has(line.id))fail('duplicate line book identity');lines.set(line.id,{...line,speaker:speaker.character,speakerName:speaker.name});}
      rows=output.lineBook.order.map(id=>{const line=lines.get(id);if(!line)fail('line book order binding');return line;}).filter(line=>(query.sceneId===undefined||line['sceneId']===query.sceneId)&&(query.speakerId===undefined||(line['speaker'] as {id:string}).id===query.speakerId));
    }
    const address={section:query.section,sceneId:query.sceneId??null,beatId:query.beatId??null,speakerId:query.speakerId??null},sliceDigest=hash({reportDigest:loaded.header.reportDigest,address,rows}),binding={kind:'screenplay-records',tenantId:loaded.key.tenantId,projectId:loaded.key.projectId,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,candidateId:loaded.key.candidateId,variant:query.variant,reportDigest:loaded.header.reportDigest,address,sliceDigest};
    return {loaded,address,rows,sliceDigest,binding};
  }
  private body(slice:Awaited<ReturnType<ScreenplayRecordsApplication['slice']>>){return {contractVersion:1 as const,tenantId:slice.loaded.key.tenantId,projectKey:slice.loaded.key.projectId,candidateId:slice.loaded.key.candidateId,variant:slice.loaded.header.variant,reportDigest:slice.loaded.header.reportDigest,sliceDigest:slice.sliceDigest,...slice.address};}
  async page(input:Context&{command:unknown}){
    const query=capture(ScreenplayRecordsPageQuerySchema,input.command),slice=await this.slice(input,query),start=query.cursor?decodeReadCursor(slice.binding,query.cursor,position).offset:0;
    if(start>=slice.rows.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','screenplay records page position');
    const rows=slice.rows.slice(start,start+(query.limit??20)).map((row,index)=>editorialRow(query.section,row,start+index));
    return fitSharedRows(ScreenplayRecordsPageSchema,rows,items=>({...this.body(slice),total:slice.rows.length,items,nextCursor:start+items.length<slice.rows.length?encodeReadCursor(slice.binding,{offset:start+items.length}):null}));
  }
  async value(input:Context&{command:unknown}){
    const query=capture(ScreenplayRecordsValueQuerySchema,input.command),address=capture(ScreenplayRecordsAddressSchema,{candidateId:query.candidateId,variant:query.variant,expectedReportDigest:query.expectedReportDigest,section:query.section,...(query.sceneId!==undefined?{sceneId:query.sceneId}:{}),...(query.beatId!==undefined?{beatId:query.beatId}:{}),...(query.speakerId!==undefined?{speakerId:query.speakerId}:{})}),slice=await this.slice(input,address),row=slice.rows[query.index];
    if(row===undefined)throw new ProjectApplicationError('NOT_FOUND','screenplay records row');
    const bytes=editorialBytes(row);if(slice.sliceDigest!==query.expectedSliceDigest||bytes.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','screenplay records value changed');
    const binding={...slice.binding,index:query.index,digest:bytes.digest},offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;if(offset>=bytes.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','screenplay records byte offset');
    const end=Math.min(offset+(query.limit??65536),bytes.bytes.length);
    return captureProjectCommand(ScreenplayRecordsValuePageSchema,{...this.body(slice),index:query.index,digest:bytes.digest,total:bytes.bytes.length,offset,data:bytes.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<bytes.bytes.length?encodeReadCursor(binding,{offset:end}):null},'screenplay records value response',983040);
  }
}
