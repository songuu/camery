import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';

export interface ScreenplayEvidenceSource{kind:'beat'|'line';id:string;label:string;text:string}
type Evidence=ScreenplayDraft['continuity'][number]['evidence'];
export interface ScreenplayEvidenceRange{start:number;end:number}
export interface ScreenplayLocalEvidence{
  sourceStatus:'found'|'missing'|'ambiguous';source:ScreenplayEvidenceSource|null;kindMatches:boolean;
  quoteStatus:'not_ready'|'missing'|'present';occurrences:number;ranges:ScreenplayEvidenceRange[];
}
export function isScreenplayEvidenceQuote(value:string):boolean{return value.length>0&&value.length<=2000&&value.trim().length>0&&value.isWellFormed()&&!value.includes('\0');}

/** Resolve the exact local ID first. Shared names, substrings and a matching quote cannot replace its target. */
export function readScreenplayLocalEvidence(sources:readonly ScreenplayEvidenceSource[],evidence:Evidence):ScreenplayLocalEvidence{
  const matches=sources.filter(source=>source.id===evidence.event.id),source=matches.length===1?matches[0]!:null;
  const result:ScreenplayLocalEvidence={sourceStatus:matches.length===0?'missing':source===null?'ambiguous':'found',source,kindMatches:source!==null&&source.kind===evidence.event.kind,quoteStatus:'not_ready',occurrences:0,ranges:[]};
  if(!source||!isScreenplayEvidenceQuote(evidence.quote))return result;
  let at=-1;
  // Advance by one UTF-16 unit so overlapping matches are counted; store at most 100 display ranges.
  while((at=source.text.indexOf(evidence.quote,at+1))!==-1){result.occurrences++;if(result.ranges.length<100)result.ranges.push({start:at,end:at+evidence.quote.length});}
  result.quoteStatus=result.occurrences>0?'present':'missing';return result;
}

/** Overlapping marks share a visual span; the original occurrence count remains independent. */
export function mergeScreenplayEvidenceRanges(ranges:readonly ScreenplayEvidenceRange[]):ScreenplayEvidenceRange[]{
  const merged:ScreenplayEvidenceRange[]=[];
  for(const range of ranges){const last=merged.at(-1);if(last&&range.start<=last.end)last.end=Math.max(last.end,range.end);else merged.push({...range});}
  return merged;
}
