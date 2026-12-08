import type {StoryboardPackage} from '@camery/ir';
import type {NativeTrendAnalyze} from '@camery/ir/native-trend-source';
import {TrendsError} from './contracts.js';
import type {TrendDigestStore} from './contracts.js';
import {readNativeTrendSource,NativeTrendSourceError} from './native-source.js';
import type {NativeTrendText} from './native-source.js';

/** Formal and candidate consumers must use identical source ranges, mechanism rules and report bindings. */
export function selectNativeTrendFragment(head:StoryboardPackage,command:NativeTrendAnalyze):NativeTrendText{
  let selection:NativeTrendText;try{selection=readNativeTrendSource(head,command.selector,command.range?.start??0,command.range?.end);}catch(error){if(error instanceof NativeTrendSourceError)throw new TrendsError(error.code,error.operation);throw error;}
  if(!command.range&&selection.nextOffset!==null)throw new TrendsError('SOURCE_LIMIT','explicit range required for long native text');
  if(!selection.text||command.mechanisms.some(mechanism=>!selection.text.includes(mechanism)))throw new TrendsError('INVALID_INPUT','mechanism must occur in native selection');return selection;
}
export async function analyzeNativeTrendSelection(trends:Pick<TrendDigestStore,'differentiateBatch'>,tenantId:string,query:NativeTrendAnalyze,selected:NativeTrendText,asOf:string){
  const segments=query.mechanisms.map(mechanism=>({id:query.selector.objectId,version:String(query.selector.objectVersion),field:query.selector.field,text:selected.text,mechanism})),batch=await trends.differentiateBatch(tenantId,query.configVersion,segments,asOf,query.minDistinctItems);
  if(batch.tenantId!==tenantId||batch.configVersion!==query.configVersion||batch.asOf!==asOf||batch.results.length!==segments.length||batch.results.some((result,index)=>{const expected=segments[index];return !expected||result.segment.id!==expected.id||result.segment.version!==expected.version||result.segment.field!==expected.field||result.segment.text!==expected.text||result.segment.mechanism!==expected.mechanism||result.minDistinctItems!==query.minDistinctItems||result.windowEnd!==asOf;}))throw new TrendsError('STORAGE_FAILED','native trend report binding');
  return {analysis:{configVersion:batch.configVersion,configHash:batch.configHash,asOf:batch.asOf,windowStart:batch.windowStart,evidenceHash:batch.evidenceHash,coverage:batch.coverage},results:batch.results.map(result=>({...result,sourcePositions:result.segmentPositions.map(position=>({start:selected.start+position.start,end:selected.start+position.end}))}))};
}
