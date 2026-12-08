import {TrendReviewReportSchema,TrendReviewReadQuerySchema,type TrendReviewReport,type TrendReviewReadQuery} from '@camery/ir/trend-review';

export class TrendReviewProjectionError extends Error{
  override readonly name='TrendReviewProjectionError';
  constructor(readonly code:'INVALID_INPUT'|'SOURCE_LIMIT',readonly operation:string){super(`Trend review projection ${operation} failed (${code})`);}
}
type Result=TrendReviewReport['results'][number];
export interface TrendReviewMechanismRow{
  index:number;mechanism:string;status:string;distinctItemCount:number;minDistinctItems:number;matchCount:number;sourceOccurrenceCount:number;
  evidenceNote:string;suggestions:string[];mechanismsToAvoid:string[];
}
export interface TrendReviewPage{
  section:TrendReviewReadQuery['section'];total:number;offset:number;returned:number;nextOffset:string|null;
  data:{mechanisms:TrendReviewMechanismRow[];matches:Result['matches'];sourcePositions:Result['sourcePositions']};
}
const PAGE_BYTES=262_144;

/** Preserve whole evidence rows and advertise the complete section size, including rows on following pages. */
export function projectTrendReviewPage(report:TrendReviewReport,query:TrendReviewReadQuery,maxBytes=PAGE_BYTES):TrendReviewPage{
  if(!Number.isInteger(maxBytes)||maxBytes<1024||maxBytes>PAGE_BYTES)throw new TrendReviewProjectionError('INVALID_INPUT','page byte allowance');
  const parsedReport=TrendReviewReportSchema.safeParse(report),parsedQuery=TrendReviewReadQuerySchema.safeParse(query);
  if(!parsedReport.success||!parsedQuery.success)throw new TrendReviewProjectionError('INVALID_INPUT','report or query');
  const value=parsedReport.data,request=parsedQuery.data;
  const candidateId=value.kind==='candidate_trend_differentiation'?value.source.candidate.candidateId:null;
  if(request.objectId!==value.source.selector.objectId||request.candidateId!==candidateId)throw new TrendReviewProjectionError('INVALID_INPUT','report source binding');
  const selected=request.mechanismIndex===undefined?undefined:value.results[request.mechanismIndex];
  if(request.mechanismIndex!==undefined&&!selected)throw new TrendReviewProjectionError('INVALID_INPUT','mechanism index');
  const mechanisms:TrendReviewMechanismRow[]=request.section==='mechanisms'?value.results.map((result,index)=>({
    index,mechanism:result.segment.mechanism,status:result.status,distinctItemCount:result.distinctItemCount,minDistinctItems:result.minDistinctItems,
    matchCount:result.matches.length,sourceOccurrenceCount:result.sourcePositions.length,evidenceNote:result.evidenceNote,suggestions:result.suggestions,mechanismsToAvoid:result.mechanismsToAvoid,
  })):[];
  const total=request.section==='mechanisms'?mechanisms.length:request.section==='matches'?selected!.matches.length:selected!.sourcePositions.length;
  if(request.offset>total)throw new TrendReviewProjectionError('INVALID_INPUT','section offset');
  const build=(length:number):TrendReviewPage=>{
    const next=request.offset+length;
    return {
      section:request.section,total,offset:request.offset,returned:length,nextOffset:next<total?String(next):null,
      data:{mechanisms:request.section==='mechanisms'?mechanisms.slice(request.offset,next):[],matches:request.section==='matches'?selected!.matches.slice(request.offset,next):[],sourcePositions:request.section==='source_positions'?selected!.sourcePositions.slice(request.offset,next):[]},
    };
  };
  let length=Math.min(request.limit,total-request.offset);
  for(;;){
    const page=build(length);let bytes:number;
    try{bytes=Buffer.byteLength(JSON.stringify(page),'utf8');}catch{throw new TrendReviewProjectionError('SOURCE_LIMIT','page serialization');}
    if(bytes<=maxBytes)return page;
    if(length<=1)throw new TrendReviewProjectionError('SOURCE_LIMIT','complete row page capacity');
    length--;
  }
}
