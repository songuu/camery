import { ApiError, Id, Progress, id, workbenchQuery, outlineInput, formalSelection, sameOutlineEntries } from './core.js';
import { ScriptProductionApi } from './script-production.js';
import { z } from 'zod';
import { OUTLINE_PRODUCTION_BYTES, OutlineProductionQuerySchema, OutlineProductionSourceSchema, type OutlineProductionQuery } from '@camery/ir/outline-production';
import { screenplayPreparationHash } from '../screenplay-prepare-pending.js';
import { SourceListSchema, SourcePageSchema, AppendReceiptSchema, ScriptReceiptSchema, SourceWindowSchema, SourceUnitDirectorySchema, SourceImportPreviewSchema, type SourceWindow, SourcePreflightQuerySchema, SourcePreflightV1Schema, SourcePreflightIssueQuerySchema, SourcePreflightIssuePageSchema, type SourcePreflightQuery, type SourcePreflightIssueQuery, SOURCE_SEARCH_PAGE_BYTES, SourceSearchQuerySchema, SourceSearchPageSchema, type SourceSearchQuery } from '@camery/ingest/contracts';
import type { PreparedSource } from '../uploads.js';
import { OutlineSourceLocateQuerySchema, OutlineSourceLocateResultSchema, outlineSourceMatchesHint, type OutlineSourceLocateQuery, OutlineCapabilitiesSchema, OutlineBriefListQuerySchema, OutlineBriefListSchema, OutlineReadBriefQuerySchema, OutlineBriefViewSchema, OutlineBriefWriteSchema, OutlineSourceListQuerySchema, OutlineSourceListSchema, OutlineListQuerySchema, OutlineRunListSchema, OutlineStatusSchema, OutlineRunViewSchema, OutlineStartSchema, OutlineConfirmSchema, OutlineRejectSchema, boundedOutlineSchema } from '@camery/script/outline/http';
import type { SourceKind } from '@camery/ingest/contracts';
import type { UploadFormat } from '../view-types.js';
const BINARY_FORMATS = new Set<UploadFormat>(['docx', 'epub', 'mobi', 'pdf']);
import { BibleCapabilitiesSchema, BibleRunListSchema, BibleStatusSchema, BibleRunViewSchema, BibleStartSchema, BibleConfirmSchema, BibleRejectSchema, boundedBibleSchema } from '@camery/bible/http';
import type { BibleStart, BibleConfirm } from '@camery/bible/http';
import { DevelopmentCapabilitiesSchema, DevelopmentBriefListSchema, DevelopmentBriefViewSchema, DevelopmentBriefWriteSchema, DevelopmentRunListSchema, DevelopmentStatusSchema, DevelopmentRunViewSchema, DevelopmentStartSchema, DevelopmentFoundationConfirmSchema, DevelopmentEpisodesConfirmSchema, DevelopmentRejectSchema, DevelopmentRedoSchema, DevelopmentRedoOptionsSchema, boundedDevelopmentSchema } from '@camery/script/http';
import type { DevelopmentBriefWrite, DevelopmentStart, DevelopmentFoundationConfirm, DevelopmentEpisodesConfirm, DevelopmentRedo } from '@camery/script/http';
import type { OutlineBriefWrite, OutlineStart, OutlineConfirm } from '@camery/script/outline/http';
import { OutlinePrepareCommandSchema, OutlineAdoptCommandSchema, OutlineRejectCommandSchema, OutlineCandidateSchema, OutlineCandidateListQuerySchema, OutlineCandidatePageSchema, OutlineReceiptSchema, OutlineReceiptQuerySchema, OutlineReceiptPageSchema, OutlineUpgradeCandidateSchema } from '@camery/ir/outline-adoption';
import type { OutlinePrepareCommand, OutlineAdoptCommand, OutlineRejectCommand, OutlineCandidateListQuery, OutlineReceiptQuery } from '@camery/ir/outline-adoption';
import { OutlineFormalCollectionSchema, OutlineFormalRefSchema, OutlineFormalListQuerySchema, OutlineFormalObjectQuerySchema, OutlineFormalSectionQuerySchema, OutlineFormalListSchema, OutlineFormalRowsSchema, OutlineFormalObjectSchema, OutlineFormalSectionPageSchema, OUTLINE_FORMAL_SECTIONS } from '@camery/ir/outline-formal';
import type { OutlineFormalCollection, OutlineFormalListQuery, OutlineFormalObjectQuery, OutlineFormalSectionQuery } from '@camery/ir/outline-formal';
import { workbenchEnvelope } from '@camery/ir/workbench';

export class SourcesOutlineApi extends ScriptProductionApi {
  list(projectId: string, cursor?: string, signal?: AbortSignal) {
    const query = cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`;
    return this.request(`/projects/${id(projectId)}/sources${query}`,SourceListSchema,signal ? { signal } : {});
  }
  sourceUnits(projectId:string,kind:SourceKind,documentId:string,window:SourceWindow,filter:'all'|'headings',afterOrdinal?:number,signal?:AbortSignal){const pin=SourceWindowSchema.safeParse(window);if(!pin.success||afterOrdinal!==undefined&&(!Number.isSafeInteger(afterOrdinal)||afterOrdinal<0)||!['all','headings'].includes(filter))throw new ApiError('INVALID_REQUEST');const query=new URLSearchParams({expectedRevision:String(pin.data.expectedRevision),expectedSourceDigest:pin.data.expectedSourceDigest,filter,...(afterOrdinal===undefined?{}:{afterOrdinal:String(afterOrdinal)})});return this.request(`/projects/${id(projectId)}/${kind==='novel'?'novels':'scripts'}/${id(documentId)}/units?${query}`,SourceUnitDirectorySchema.refine(value=>value.documentId===documentId&&value.kind===kind&&value.revision===pin.data.expectedRevision&&value.sourceDigest===pin.data.expectedSourceDigest&&value.filter===filter&&value.items.every((item,index)=>item.ordinal>(index===0?(afterOrdinal??-1):value.items[index-1]!.ordinal)&&item.ordinal<value.unitCount&&item.start<item.end&&item.end<=value.totalCharacters)&&(value.nextAfterOrdinal===null||value.items.length>0&&value.nextAfterOrdinal===value.items.at(-1)!.ordinal)),signal?{signal}:{});}
  read(projectId: string, kind: SourceKind, documentId: string, offset?: number, signal?: AbortSignal, before?: number,window?:SourceWindow) {
    if (offset !== undefined && before !== undefined || [offset,before].some(value=>value!==undefined && (!Number.isSafeInteger(value) || value<0))) throw new ApiError('INVALID_REQUEST');
    const pin=window===undefined?undefined:SourceWindowSchema.parse(window),query=new URLSearchParams({...((before!==undefined)?{before:String(before)}:offset===undefined?{}:{offset:String(offset)}),...(pin?{expectedRevision:String(pin.expectedRevision),expectedSourceDigest:pin.expectedSourceDigest}:{})});
    return this.request(`/projects/${id(projectId)}/${kind === 'novel' ? 'novels' : 'scripts'}/${id(documentId)}${query.size?'?'+query:''}`,SourcePageSchema.refine(value=>value.documentId===documentId&&value.kind===kind&&(!pin||value.revision===pin.expectedRevision&&value.sourceDigest===pin.expectedSourceDigest)),signal ? { signal } : {});
  }
  append(projectId: string, documentId: string, command: { batchId: string; text: string; expectedRevision: number; title?: string }) {
    return this.request(`/projects/${id(projectId)}/novels/${id(documentId)}/batches`,AppendReceiptSchema,{ method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify(command) });
  }
  script(projectId: string, documentId: string, format: Exclude<UploadFormat,'novel'>, title: string, bytes: Uint8Array) {
    return this.request(`/projects/${id(projectId)}/scripts/${id(documentId)}/${format}?title=${encodeURIComponent(title)}`,ScriptReceiptSchema,
      { method: 'PUT', headers: { 'Content-Type':'application/octet-stream' }, body: Uint8Array.from(bytes).buffer });
  }
  previewSource(projectId:string,source:PreparedSource,signal?:AbortSignal) {
    if(source.format==='novel'&&source.novelText===null)throw new ApiError('INVALID_REQUEST');
    const response=SourceImportPreviewSchema.refine(value=>value.title===source.title&&value.format===source.format&&value.originalDigest===source.digest
      &&(BINARY_FORMATS.has(value.format)||value.sourceDigest===value.originalDigest)
      &&value.counts.reduce((total,item)=>total+item.count,0)===value.unitCount&&new Set(value.counts.map(item=>item.kind)).size===value.counts.length
      &&value.excerpt.end<=value.totalCharacters&&value.excerpt.text.isWellFormed()&&value.firstUnits.length===Math.min(value.unitCount,20)
      &&value.firstUnits.every((unit,index)=>unit.ordinal===index&&unit.start===(index===0?0:value.firstUnits[index-1]!.end)&&unit.end>unit.start&&unit.end<=value.totalCharacters));
    const suffix=source.format==='novel'?'novel':`scripts/${source.format}?title=${encodeURIComponent(source.title)}`;
    return this.request(`/projects/${id(projectId)}/source-previews/${suffix}`,response,{method:'POST',
      headers:{'Content-Type':source.format==='novel'?'application/json':'application/octet-stream'},
      body:source.format==='novel'?JSON.stringify({title:source.title,text:source.novelText}):Uint8Array.from(source.bytes).buffer,
      ...(signal?{signal}:{}),
    });
  }
  sourceSearch(projectId:string,documentId:string,query:SourceSearchQuery,signal?:AbortSignal){
    const parsed=boundedOutlineSchema(SourceSearchQuerySchema,32768).safeParse(query);if(!parsed.success)throw new ApiError('INVALID_REQUEST');const command=parsed.data;
    const response=SourceSearchPageSchema.refine(value=>{
      const source=value.sourceRef,ranges=value.selectedRanges,start=(command.afterIndex??-1)+1;
      return source.documentId===documentId&&source.kind===command.kind&&source.revision===command.expectedRevision&&source.sourceDigest===command.expectedSourceDigest
        &&(source.kind==='novel')===(source.format==='novel')&&(BINARY_FORMATS.has(source.format)||source.originalDigest===source.sourceDigest)&&value.literal===command.literal
        &&ranges.length===command.ordinalRanges.length&&ranges.every((range,index)=>range.startOrdinal===command.ordinalRanges[index]!.startOrdinal&&range.endOrdinal===command.ordinalRanges[index]!.endOrdinal&&range.endOrdinal<=source.unitCount&&range.end<=source.totalCharacters&&(index===0||range.start>=ranges[index-1]!.end))
        &&value.total<=ranges.reduce((sum,range)=>sum+range.end-range.start,0)&&start<=value.total&&value.items.length===Math.min(command.limit??20,value.total-start)
        &&value.items.every((item,index)=>{
          const range=ranges[item.rangeIndex],excerpt=item.excerpt;
          return !!range&&item.index===start+index&&item.start>=range.start&&item.end<=range.end&&item.end-item.start===command.literal.length
            &&excerpt.start>=range.start&&excerpt.start<=item.start&&excerpt.end>=item.end&&excerpt.end<=range.end&&item.start-excerpt.start<=65&&excerpt.end-item.end<=65
            &&excerpt.text.isWellFormed()&&excerpt.text.slice(item.start-excerpt.start,item.end-excerpt.start)===command.literal&&(index===0||item.rangeIndex>=value.items[index-1]!.rangeIndex);
        })&&value.nextAfterIndex===(start+value.items.length<value.total?start+value.items.length-1:null);
    });
    return this.request(`/projects/${id(projectId)}/sources/${id(documentId)}/search`,boundedOutlineSchema(response,SOURCE_SEARCH_PAGE_BYTES),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(command),signal:signal??null});
  }
  sourcePreflightIssues(projectId:string,documentId:string,query:SourcePreflightIssueQuery,signal?:AbortSignal){
    const parsed=boundedOutlineSchema(SourcePreflightIssueQuerySchema,32768).safeParse(query);if(!parsed.success)throw new ApiError('INVALID_REQUEST');const command=parsed.data;
    const response=SourcePreflightIssuePageSchema.refine(value=>{
      const source=value.sourceRef,ranges=value.selectedRanges,start=(command.afterIndex??-1)+1;
      return source.documentId===documentId&&source.kind===command.kind&&source.revision===command.expectedRevision&&source.sourceDigest===command.expectedSourceDigest
        &&(source.kind==='novel')===(source.format==='novel')&&(BINARY_FORMATS.has(source.format)||source.originalDigest===source.sourceDigest)
        &&ranges.length===command.ordinalRanges.length&&ranges.every((range,index)=>range.startOrdinal===command.ordinalRanges[index]!.startOrdinal&&range.endOrdinal===command.ordinalRanges[index]!.endOrdinal&&range.endOrdinal<=source.unitCount&&range.end<=source.totalCharacters&&(index===0||range.start>=ranges[index-1]!.end))
        &&start<=value.total&&value.items.length===Math.min(command.limit??20,value.total-start)&&value.items.every((item,index)=>item.index===start+index&&(item.issue.locator.kind==='document'||ranges.some(range=>item.issue.locator.kind==='unit'&&item.issue.locator.ordinal>=range.startOrdinal&&item.issue.locator.ordinal<range.endOrdinal&&item.issue.locator.start>=range.start&&item.issue.locator.end<=range.end&&item.issue.locator.start<item.issue.locator.end)))
        &&(value.nextAfterIndex!==null)===(start+value.items.length<value.total);
    });
    return this.request(`/projects/${id(projectId)}/sources/${id(documentId)}/preflight/issues`,boundedOutlineSchema(response,65536),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(command),signal:signal??null});
  }
  sourcePreflight(projectId:string,documentId:string,query:SourcePreflightQuery,signal?:AbortSignal) {
    const command=SourcePreflightQuerySchema.parse(query);
    const response=SourcePreflightV1Schema.refine(value=>{
      const source=value.sourceRef,ranges=value.selectedRanges;
      if(source.documentId!==documentId||source.kind!==command.kind||source.revision!==command.expectedRevision||source.sourceDigest!==command.expectedSourceDigest
        ||(source.kind==='novel')!==(source.format==='novel')||(!BINARY_FORMATS.has(source.format)&&source.originalDigest!==source.sourceDigest)
        ||ranges.length!==command.ordinalRanges.length||ranges.some((range,index)=>range.startOrdinal!==command.ordinalRanges[index]!.startOrdinal||range.endOrdinal!==command.ordinalRanges[index]!.endOrdinal||range.endOrdinal>source.unitCount||range.end>source.totalCharacters||index>0&&range.start<ranges[index-1]!.end)
        ||value.counts.selectedUnits!==ranges.reduce((sum,range)=>sum+range.endOrdinal-range.startOrdinal,0)||value.counts.selectedCharacters!==ranges.reduce((sum,range)=>sum+range.end-range.start,0)
        ||value.counts.byKind.reduce((sum,item)=>sum+item.count,0)!==value.counts.selectedUnits||new Set(value.counts.byKind.map(item=>item.kind)).size!==value.counts.byKind.length
        ||value.issueCount<value.issues.length||value.issuesTruncated!==(value.issueCount>value.issues.length))return false;
      const selected=(ordinal:number,start:number,end:number)=>ranges.some(range=>ordinal>=range.startOrdinal&&ordinal<range.endOrdinal&&start>=range.start&&end<=range.end);
      if(value.preview.units.reduce((sum,unit)=>sum+unit.text.length,0)>20000||value.preview.units.some((unit,index)=>unit.end-unit.start!==unit.text.length||unit.end<=unit.start||unit.unitEnd<unit.end||!unit.text.isWellFormed()||!selected(unit.ordinal,unit.start,unit.unitEnd)||index>0&&unit.ordinal<=value.preview.units[index-1]!.ordinal)
        ||value.issues.some(issue=>issue.locator.kind==='unit'&&(issue.locator.start>=issue.locator.end||!selected(issue.locator.ordinal,issue.locator.start,issue.locator.end))))return false;
      return value.nextActions.every(action=>action.sourceRevision===source.revision&&action.sourceDigest===source.sourceDigest&&action.enabled===(action.reasonCodes.length===0)&&action.selectedRanges.length===ranges.length&&action.selectedRanges.every((range,index)=>JSON.stringify(range)===JSON.stringify(ranges[index]))
        &&(action.enabled?value.counts.selectedUnits===source.unitCount&&value.counts.selectedCharacters===source.totalCharacters:true));
    });
    return this.request(`/projects/${id(projectId)}/sources/${id(documentId)}/preflight`,boundedOutlineSchema(response,983040),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(command),...(signal?{signal}:{})});
  }
  outlineLocateSource(projectId:string,input:OutlineSourceLocateQuery,signal?:AbortSignal) {
    const hint=OutlineSourceLocateQuerySchema.parse(input),schema=OutlineSourceLocateResultSchema.refine(value=>outlineSourceMatchesHint(value.source,hint));
    return this.request(`/projects/${id(projectId)}/outlines/sources/locate`,schema,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(hint),...(signal?{signal}:{})});
  }
  checkpoint(projectId: string, documentId: string, command: { sourceDigest: string; offset: number; expectedVersion: number }) {
    return this.request(`/projects/${id(projectId)}/novels/${id(documentId)}/checkpoint`,Progress,{ method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(command) });
  }
  bibleCapabilities(projectId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/bibles/capabilities`,BibleCapabilitiesSchema,signal?{signal}:{});}
  bibleList(projectId:string,cursor?:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/bibles${cursor===undefined?'':`?cursor=${encodeURIComponent(cursor)}`}`,boundedBibleSchema(BibleRunListSchema),signal?{signal}:{});}
  bibleStatus(projectId:string,runId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/bibles/${id(runId)}/status`,BibleStatusSchema.refine(value=>value.runId===runId),signal?{signal}:{});}
  bibleRead(projectId:string,runId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/bibles/${id(runId)}`,boundedBibleSchema(BibleRunViewSchema.refine(value=>value.runId===runId)),signal?{signal}:{});}
  bibleSource(projectId:string,runId:string,target=0,signal?:AbortSignal,direction?:'before'){
    if(!Number.isSafeInteger(target)||target<0)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/bibles/${id(runId)}/source?${direction==='before'?'before':'offset'}=${target}`,SourcePageSchema,signal?{signal}:{});
  }
  bibleStart(projectId:string,command:BibleStart){
    const parsed=BibleStartSchema.safeParse(command);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/bibles`,BibleStatusSchema,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  bibleConfirm(projectId:string,runId:string,decision:BibleConfirm){
    const parsed=boundedBibleSchema(BibleConfirmSchema).safeParse(decision);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/bibles/${id(runId)}/confirm`,boundedBibleSchema(BibleRunViewSchema),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  bibleReject(projectId:string,runId:string,reason:string){
    const parsed=BibleRejectSchema.safeParse({reason});if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/bibles/${id(runId)}/reject`,boundedBibleSchema(BibleRunViewSchema),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  developmentCapabilities(projectId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/development/capabilities`,DevelopmentCapabilitiesSchema,signal?{signal}:{});}
  outlineCapabilities(projectId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/outlines/capabilities`,OutlineCapabilitiesSchema,signal?{signal}:{});}
  outlineBriefList(projectId:string,cursor?:string,signal?:AbortSignal){
    const query=OutlineBriefListQuerySchema.safeParse(cursor===undefined?{}:{cursor});if(!query.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/outlines/briefs${workbenchQuery(query.data)}`,OutlineBriefListSchema,signal?{signal}:{});
  }
  outlineBrief(projectId:string,briefId:string,revision?:number,signal?:AbortSignal){
    if(revision!==undefined&&(!Number.isSafeInteger(revision)||revision<1))throw new ApiError('INVALID_REQUEST');
    const query=OutlineReadBriefQuerySchema.safeParse(revision===undefined?{}:{revision:String(revision)});if(!query.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/outlines/briefs/${id(briefId)}${workbenchQuery(query.data)}`,OutlineBriefViewSchema.refine(value=>value.brief.briefId===briefId&&(revision===undefined||value.brief.revision===revision)),signal?{signal}:{});
  }
  outlineSaveBrief(projectId:string,command:OutlineBriefWrite){
    const parsed=OutlineBriefWriteSchema.safeParse(command);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/outlines/briefs`,OutlineBriefViewSchema.refine(value=>value.brief.briefId===parsed.data.briefId&&value.brief.revision===parsed.data.expectedRevision+1),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  outlineSources(projectId:string,kind:'development'|'bible',cursor?:string,signal?:AbortSignal){
    const query=OutlineSourceListQuerySchema.safeParse(cursor===undefined?{kind}:{kind,cursor});if(!query.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/outlines/sources${workbenchQuery(query.data)}`,OutlineSourceListSchema.refine(value=>value.items.every(item=>item.source.kind===query.data.kind)),signal?{signal}:{});
  }
  outlineList(projectId:string,cursor?:string,signal?:AbortSignal){
    const query=OutlineListQuerySchema.safeParse(cursor===undefined?{}:{cursor});if(!query.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/outlines${workbenchQuery(query.data)}`,OutlineRunListSchema,signal?{signal}:{});
  }
  outlineStatus(projectId:string,runId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/outlines/${id(runId)}/status`,OutlineStatusSchema.refine(value=>value.runId===runId),signal?{signal}:{});}
  outlineRead(projectId:string,runId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/outlines/${id(runId)}`,OutlineRunViewSchema.refine(value=>value.runId===runId),signal?{signal}:{});}
  outlineStart(projectId:string,command:OutlineStart){
    const parsed=OutlineStartSchema.safeParse(command);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/outlines`,OutlineStatusSchema.refine(value=>value.runId===parsed.data.runId&&value.briefId===parsed.data.briefId&&value.briefRevision===parsed.data.expectedRevision),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  outlineConfirm(projectId:string,runId:string,decision:OutlineConfirm){
    const parsed=OutlineConfirmSchema.safeParse(decision);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    // An HTTP success must contain this human decision; a pending or unrelated audit cannot acknowledge it.
    const response=OutlineRunViewSchema.refine(value=>value.runId===runId&&value.candidate?.digest===parsed.data.candidateDigest&&value.review?.status==='reviewed'&&value.review.candidateDigest===parsed.data.candidateDigest&&JSON.stringify(value.review.output)===JSON.stringify(parsed.data.output)&&sameOutlineEntries(value.review.ablations,parsed.data.ablations,item=>item.genre)&&sameOutlineEntries(value.review.waivers,parsed.data.waivers,item=>item.issueId));
    return this.request(`/projects/${id(projectId)}/outlines/${id(runId)}/confirm`,response,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  outlineReject(projectId:string,runId:string,reason:string){
    const parsed=OutlineRejectSchema.safeParse({reason});if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/outlines/${id(runId)}/reject`,OutlineRunViewSchema.refine(value=>value.runId===runId&&value.review?.status==='rejected'&&value.review.reason===parsed.data.reason),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  private outlineRequest<T>(path:string,schema:z.ZodType<T>,init:RequestInit={}){return this.workbenchRequest(path,boundedOutlineSchema(workbenchEnvelope(schema),983040),init).then(value=>value.data);}
  workbenchUpgradeCandidate(projectId:string,candidateId:string,signal?:AbortSignal){
    outlineInput(OutlineFormalRefSchema.shape.id,candidateId);
    return this.outlineRequest(`/projects/${id(projectId)}/workbench/schema-upgrades/${id(candidateId)}`,OutlineUpgradeCandidateSchema.refine(value=>value.candidate.projectKey===projectId&&value.candidate.candidateId===candidateId),{signal:signal??null});
  }
  outlinePrepareCandidate(projectId:string,runId:string,command:OutlinePrepareCommand,signal?:AbortSignal){
    const parsed=outlineInput(OutlinePrepareCommandSchema,command);
    return this.outlineRequest(`/projects/${id(projectId)}/outline/${id(runId)}/candidates`,OutlineCandidateSchema.refine(value=>value.projectKey===projectId&&value.runId===runId&&value.applicationId===parsed.applicationId),{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':parsed.applicationId},body:JSON.stringify(parsed),signal:signal??null});
  }
  outlineCandidates(projectId:string,query:OutlineCandidateListQuery={},signal?:AbortSignal){
    const selection=outlineInput(OutlineCandidateListQuerySchema,query);
    return this.outlineRequest(`/projects/${id(projectId)}/outline-adoption/candidates${workbenchQuery(selection)}`,OutlineCandidatePageSchema.refine(value=>(selection.limit===undefined||value.items.length<=selection.limit)&&value.items.every(item=>selection.runId===undefined||item.runId===selection.runId)),{signal:signal??null});
  }
  outlineCandidate(projectId:string,candidateId:string,signal?:AbortSignal){
    outlineInput(OutlineFormalRefSchema.shape.id,candidateId);
    return this.outlineRequest(`/projects/${id(projectId)}/outline-adoption/candidates/${id(candidateId)}`,OutlineCandidateSchema.refine(value=>value.projectKey===projectId&&value.candidateId===candidateId),{signal:signal??null});
  }
  async outlineProductionSource(projectId:string,candidateId:string,query:OutlineProductionQuery,tenantId:string,userId:string,signal?:AbortSignal){
    outlineInput(OutlineFormalRefSchema.shape.id,candidateId);const expected=outlineInput(OutlineProductionQuerySchema,query);
    if(!Id.safeParse(tenantId).success||!Id.safeParse(userId).success)throw new ApiError('INVALID_REQUEST');
    const response=OutlineProductionSourceSchema.refine(value=>value.tenantId===tenantId&&value.projectKey===projectId&&value.subjectId===userId&&value.candidateId===candidateId&&value.applicationId===expected.expectedApplicationId&&value.run.id===expected.expectedRunId&&value.snapshotRevision===expected.expectedSnapshotRevision&&value.writeVersion===expected.expectedWriteVersion);
    const value=await this.outlineRequest(`/projects/${id(projectId)}/outline-adoption/candidates/${id(candidateId)}/production-source`,boundedOutlineSchema(response,OUTLINE_PRODUCTION_BYTES),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(expected),signal:signal??null}),{handoffDigest,...body}=value;
    let digest:string;try{digest=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(digest!==handoffDigest)throw new ApiError('BAD_RESPONSE');return value;
  }
  outlineAdoptCandidate(projectId:string,candidateId:string,requestId:string,command:OutlineAdoptCommand,signal?:AbortSignal){return this.outlineDecision(projectId,candidateId,requestId,'adopt',outlineInput(OutlineAdoptCommandSchema,command),signal);}
  outlineRejectCandidate(projectId:string,candidateId:string,requestId:string,command:OutlineRejectCommand,signal?:AbortSignal){return this.outlineDecision(projectId,candidateId,requestId,'reject',outlineInput(OutlineRejectCommandSchema,command),signal);}
  private outlineDecision(projectId:string,candidateId:string,requestId:string,action:'adopt'|'reject',command:OutlineAdoptCommand|OutlineRejectCommand,signal?:AbortSignal){
    outlineInput(OutlineFormalRefSchema.shape.id,candidateId);outlineInput(Id,requestId);
    // Failed operations can retain an earlier native adoption/rejection audit; that evidence is not a new successful decision.
    const response=OutlineReceiptSchema.refine(value=>value.projectKey===projectId&&value.candidateId===candidateId&&value.kind==='decision'&&value.requestId===requestId&&(value.issueCount>0||(action==='adopt'?value.rejection===null:value.adoption===null&&(!value.rejection||'reason' in command&&value.rejection.reason===command.reason))));
    return this.outlineRequest(`/projects/${id(projectId)}/outline-adoption/candidates/${id(candidateId)}/${action}`,response,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':requestId},body:JSON.stringify(command),signal:signal??null});
  }
  outlineReceiptMessages(projectId:string,candidateId:string,query:OutlineReceiptQuery,signal?:AbortSignal){
    outlineInput(OutlineFormalRefSchema.shape.id,candidateId);const selection=outlineInput(OutlineReceiptQuerySchema,query);
    const response=OutlineReceiptPageSchema.refine(value=>value.projectKey===projectId&&value.candidateId===candidateId&&value.kind===selection.kind&&value.requestId===selection.requestId&&value.section===selection.section&&(selection.limit===undefined||value.items.length<=selection.limit));
    return this.outlineRequest(`/projects/${id(projectId)}/outline-adoption/candidates/${id(candidateId)}/receipts${workbenchQuery(selection)}`,response,{signal:signal??null});
  }
  formalOutlineList(projectId:string,query:OutlineFormalListQuery={},signal?:AbortSignal){
    const selection=outlineInput(OutlineFormalListQuerySchema,query);
    return this.outlineRequest(`/projects/${id(projectId)}/formal-outline${workbenchQuery(selection)}`,OutlineFormalListSchema.refine(value=>value.projectKey===projectId&&formalSelection(selection,value.snapshotRevision,value.items)),{signal:signal??null});
  }
  formalOutlineRows(projectId:string,query:OutlineFormalListQuery={},signal?:AbortSignal){
    const selection=outlineInput(OutlineFormalListQuerySchema,query);
    return this.outlineRequest(`/projects/${id(projectId)}/formal-outline/rows${workbenchQuery(selection)}`,OutlineFormalRowsSchema.refine(value=>value.projectKey===projectId&&formalSelection(selection,value.snapshotRevision,value.rows)),{signal:signal??null});
  }
  formalOutlineObject(projectId:string,collection:OutlineFormalCollection,objectId:string,query:OutlineFormalObjectQuery={},signal?:AbortSignal){
    outlineInput(OutlineFormalCollectionSchema,collection);outlineInput(OutlineFormalRefSchema.shape.id,objectId);const selection=outlineInput(OutlineFormalObjectQuerySchema,query);
    return this.outlineRequest(`/projects/${id(projectId)}/formal-outline/${id(collection)}/${id(objectId)}${workbenchQuery(selection)}`,OutlineFormalObjectSchema.refine(value=>value.projectKey===projectId&&value.ref.collection===collection&&value.ref.id===objectId&&(selection.revision===undefined||value.snapshotRevision===selection.revision)),{signal:signal??null});
  }
  formalOutlineSection(projectId:string,collection:OutlineFormalCollection,objectId:string,query:OutlineFormalSectionQuery,signal?:AbortSignal){
    outlineInput(OutlineFormalCollectionSchema,collection);outlineInput(OutlineFormalRefSchema.shape.id,objectId);const selection=outlineInput(OutlineFormalSectionQuerySchema,query);if(OUTLINE_FORMAL_SECTIONS[selection.section].collection!==collection)throw new ApiError('INVALID_REQUEST');
    const response=OutlineFormalSectionPageSchema.refine(value=>value.projectKey===projectId&&value.ref.collection===collection&&value.ref.id===objectId&&value.section===selection.section&&(selection.revision===undefined||value.snapshotRevision===selection.revision)&&(selection.limit===undefined||value.items.length<=selection.limit));
    return this.outlineRequest(`/projects/${id(projectId)}/formal-outline/${id(collection)}/${id(objectId)}/sections${workbenchQuery(selection)}`,response,{signal:signal??null});
  }
  developmentBriefList(projectId:string,cursor?:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/development/briefs${cursor===undefined?'':`?cursor=${encodeURIComponent(cursor)}`}`,boundedDevelopmentSchema(DevelopmentBriefListSchema),signal?{signal}:{});}
  developmentList(projectId:string,cursor?:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/development${cursor===undefined?'':`?cursor=${encodeURIComponent(cursor)}`}`,boundedDevelopmentSchema(DevelopmentRunListSchema),signal?{signal}:{});}
  developmentBrief(projectId:string,briefId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/development/briefs/${id(briefId)}`,boundedDevelopmentSchema(DevelopmentBriefViewSchema.refine(value=>value.brief.briefId===briefId)),signal?{signal}:{});}
  developmentPutBrief(projectId:string,command:DevelopmentBriefWrite){
    const parsed=boundedDevelopmentSchema(DevelopmentBriefWriteSchema).safeParse(command);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/development/briefs`,boundedDevelopmentSchema(DevelopmentBriefViewSchema.refine(value=>value.brief.briefId===parsed.data.briefId&&value.brief.revision===parsed.data.expectedRevision+1)),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  developmentStart(projectId:string,command:DevelopmentStart){
    const parsed=DevelopmentStartSchema.safeParse(command);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/development`,DevelopmentStatusSchema.refine(value=>value.runId===parsed.data.runId),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  developmentRead(projectId:string,runId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/development/${id(runId)}`,boundedDevelopmentSchema(DevelopmentRunViewSchema.refine(value=>value.runId===runId)),signal?{signal}:{});}
  developmentStatus(projectId:string,runId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/development/${id(runId)}/status`,DevelopmentStatusSchema.refine(value=>value.runId===runId),signal?{signal}:{});}
  developmentRedoOptions(projectId:string,runId:string,signal?:AbortSignal){return this.request(`/projects/${id(projectId)}/development/${id(runId)}/redo`,boundedDevelopmentSchema(DevelopmentRedoOptionsSchema.refine(value=>value.runId===runId)),signal?{signal}:{});}
  developmentRedo(projectId:string,sourceRunId:string,stage:'foundation'|'episodes',command:DevelopmentRedo){
    if(stage!=='foundation'&&stage!=='episodes')throw new ApiError('INVALID_REQUEST');
    const parsed=boundedDevelopmentSchema(DevelopmentRedoSchema).safeParse(command);if(!parsed.success||parsed.data.runId===sourceRunId||(stage==='foundation')!==(parsed.data.expectedFoundationReviewDigest===null))throw new ApiError('INVALID_REQUEST');
    const expected=parsed.data;
    const response=DevelopmentRunViewSchema.refine(value=>value.runId===expected.runId&&value.brief.digest===expected.expectedBriefDigest&&value.origin?.sourceRunId===sourceRunId&&value.origin.sourceRunDigest===expected.expectedSourceRunDigest&&value.origin.stage===stage
      &&(stage==='foundation'?value.origin.foundation===null:value.origin.foundation?.reviewDigest===expected.expectedFoundationReviewDigest&&value.foundation.review?.status==='reviewed'&&value.foundation.review.digest===expected.expectedFoundationReviewDigest));
    return this.request(`/projects/${id(projectId)}/development/${id(sourceRunId)}/redo/${stage}`,boundedDevelopmentSchema(response),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(expected)});
  }
  developmentConfirm(projectId:string,runId:string,stage:'foundation'|'episodes',decision:DevelopmentFoundationConfirm|DevelopmentEpisodesConfirm){
    if(stage!=='foundation'&&stage!=='episodes')throw new ApiError('INVALID_REQUEST');
    const parsed=stage==='foundation'?boundedDevelopmentSchema(DevelopmentFoundationConfirmSchema).safeParse(decision):boundedDevelopmentSchema(DevelopmentEpisodesConfirmSchema).safeParse(decision);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/development/${id(runId)}/${stage}/confirm`,boundedDevelopmentSchema(DevelopmentRunViewSchema.refine(value=>value.runId===runId)),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
  developmentReject(projectId:string,runId:string,stage:'foundation'|'episodes',reason:string){
    if(stage!=='foundation'&&stage!=='episodes')throw new ApiError('INVALID_REQUEST');
    const parsed=DevelopmentRejectSchema.safeParse({reason});if(!parsed.success)throw new ApiError('INVALID_REQUEST');
    return this.request(`/projects/${id(projectId)}/development/${id(runId)}/${stage}/reject`,boundedDevelopmentSchema(DevelopmentRunViewSchema.refine(value=>value.runId===runId)),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed.data)});
  }
}
