import type {SourcePreflightV1} from '@camery/ingest/contracts';
import type {BibleStartSource} from './view-types.js';

/** The current Bible API consumes one whole, exact source window. */
export function isWholeBibleSource(source:BibleStartSource):boolean {
  const selection=source.preflightSelection;if(!selection)return true;
  const ranges=selection.ranges;
  return ranges.length>0&&ranges[0]!.startOrdinal===0&&ranges[0]!.start===0
    &&ranges.at(-1)!.endOrdinal===selection.unitCount&&ranges.at(-1)!.end===source.totalCharacters
    &&ranges.every((range,index)=>range.startOrdinal<range.endOrdinal&&range.start<range.end&&(index===0||range.startOrdinal===ranges[index-1]!.endOrdinal&&range.start===ranges[index-1]!.end));
}

export function bibleSourceFromPreflight(value:SourcePreflightV1):BibleStartSource|null {
  const action=value.nextActions.find(item=>item.actionId==='story-bible');
  if(!action?.enabled||action.reasonCodes.length||action.sourceRevision!==value.sourceRef.revision||action.sourceDigest!==value.sourceRef.sourceDigest)return null;
  const ref=value.sourceRef,source:BibleStartSource=Object.freeze({documentId:ref.documentId,title:ref.title,kind:ref.kind,revision:ref.revision,sourceDigest:ref.sourceDigest,totalCharacters:ref.totalCharacters,
    preflightSelection:Object.freeze({unitCount:ref.unitCount,ranges:Object.freeze(value.selectedRanges.map(range=>Object.freeze({...range})))})});
  return isWholeBibleSource(source)?source:null;
}
