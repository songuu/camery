import {SourcePreflightQuerySchema,SourcePreflightV1Schema,SourcePreflightIssueQuerySchema,SourcePreflightIssuePageSchema,SourceSearchQuerySchema,SourceSearchPageSchema} from './contracts.js';
import type {SourcePreflightV1,SourcePreflightIssuePage,SourcePreflightQuery,SourceSearchPage} from './contracts.js';
import type {SourcePageInput} from './document.js';
import {validateImportedDocument} from './document.js';
import {DocumentIdentity,DocumentTitle} from './session.js';
import {ImportError} from './types.js';
import type {ImportUnit} from './types.js';
import {freeze} from './data.js';

function boundary(text:string,offset:number){const before=text.charCodeAt(offset-1),after=text.charCodeAt(offset);return !(before>=0xd800&&before<=0xdbff&&after>=0xdc00&&after<=0xdfff);}
function label(text:string){let end=Math.min(text.length,120);if(!boundary(text,end))end--;return text.slice(0,end);}

function captureSelection(input:SourcePageInput,query:unknown){
  const parsed=SourcePreflightQuerySchema.safeParse(query),title=DocumentTitle.safeParse(input.title);
  if(!parsed.success||!title.success||!DocumentIdentity.shape.documentId.safeParse(input.documentId).success||!Number.isSafeInteger(input.revision)||input.revision<1)throw new ImportError('INVALID_INPUT','source preflight');
  const command=parsed.data,document=validateImportedDocument(input.document);
  if(command.kind!==input.kind||(input.kind==='novel')!==(document.format==='novel'))throw new ImportError('INVALID_INPUT','source preflight kind');
  if(command.expectedRevision!==input.revision||command.expectedSourceDigest!==document.sourceDigest)throw new ImportError('CONFLICT','source preflight window changed');
  if(command.ordinalRanges.some(range=>range.endOrdinal>document.units.length))throw new ImportError('INVALID_INPUT','source preflight range');
  const selectedRanges=command.ordinalRanges.map(range=>({...range,start:document.units[range.startOrdinal]!.start,end:document.units[range.endOrdinal-1]!.end}));
  const sourceRef={documentId:input.documentId,title:title.data,kind:input.kind,format:document.format,revision:input.revision,sourceDigest:document.sourceDigest,originalDigest:document.originalDigest,offsetUnit:'utf16' as const,totalCharacters:document.text.length,unitCount:document.units.length};
  return {command,document,selectedRanges,sourceRef};
}
function* selectionIssues(document:ReturnType<typeof validateImportedDocument>,ranges:SourcePreflightQuery['ordinalRanges']):Generator<SourcePreflightV1['issues'][number]>{
  for(const code of document.warnings)yield {code,severity:'warn',locator:{kind:'document',offsetUnit:'utf16'},messageKey:'source.import_warning'};
  for(const range of ranges)for(let ordinal=range.startOrdinal;ordinal<range.endOrdinal;ordinal++){
    const unit=document.units[ordinal]!;if(unit.kind==='unknown')yield {code:'UNKNOWN_UNIT',severity:'warn',locator:{kind:'unit',ordinal,start:unit.start,end:unit.end,offsetUnit:'utf16'},messageKey:'source.unknown_unit'};
  }
}
/** Stored source only: selection does not change text, reading position or business records. */
export function createSourcePreflight(input:SourcePageInput,query:unknown,capabilities:{readonly bibleAvailable:boolean;readonly canRunTasks:boolean}):SourcePreflightV1 {
  const {command,document,selectedRanges,sourceRef}=captureSelection(input,query);
  const counts=new Map<ImportUnit['kind'],number>();let selectedUnits=0,selectedCharacters=0,previewCharacters=0,issueCount=0;
  const issues:SourcePreflightV1['issues']=[],units:SourcePreflightV1['preview']['units']=[];
  for(const issue of selectionIssues(document,command.ordinalRanges)){issueCount++;if(issues.length<200)issues.push(issue);}
  for(const range of command.ordinalRanges)for(let ordinal=range.startOrdinal;ordinal<range.endOrdinal;ordinal++){
    const unit=document.units[ordinal]!;selectedUnits++;selectedCharacters+=unit.end-unit.start;counts.set(unit.kind,(counts.get(unit.kind)??0)+1);
    if(units.length>=200||previewCharacters>=20000)continue;
    let end=Math.min(unit.end,unit.start+20000-previewCharacters);if(!boundary(document.text,end))end--;
    if(end===unit.start)continue;
    units.push({ordinal,kind:unit.kind,title:label(unit.title),speaker:unit.speaker===null?null:label(unit.speaker),labelTruncated:unit.title.length>120||(unit.speaker?.length??0)>120,start:unit.start,end,unitEnd:unit.end,text:document.text.slice(unit.start,end)});
    previewCharacters+=end-unit.start;
  }
  const reasons:SourcePreflightV1['nextActions'][number]['reasonCodes']=[];
  if(!capabilities.bibleAvailable)reasons.push('MODULE_UNAVAILABLE');
  if(!capabilities.canRunTasks)reasons.push('TASK_PERMISSION_REQUIRED');
  // The existing Bible start contract freezes an entire source; it cannot consume a partial range.
  if(selectedRanges[0]!.startOrdinal!==0||selectedRanges.at(-1)!.endOrdinal!==document.units.length||selectedUnits!==document.units.length)reasons.push('RANGE_NOT_SUPPORTED');
  return freeze(SourcePreflightV1Schema.parse({version:1,
    sourceRef,
    selectedRanges,counts:{selectedUnits,selectedCharacters,byKind:[...counts].map(([kind,count])=>({kind,count}))},issues,issueCount,issuesTruncated:issueCount>issues.length,
    preview:{units,truncated:units.length<selectedUnits||previewCharacters<selectedCharacters},
    nextActions:[{actionId:'story-bible',enabled:reasons.length===0,reasonCodes:reasons,sourceRevision:input.revision,sourceDigest:document.sourceDigest,selectedRanges}],readOnly:true,approval:'not_checked',
  }));
}

/** Complete issue positions, bounded pages: the existing 200-row preview is never used as the source. */
export function createSourcePreflightIssues(input:SourcePageInput,query:unknown):SourcePreflightIssuePage{
  const parsed=SourcePreflightIssueQuerySchema.safeParse(query);if(!parsed.success)throw new ImportError('INVALID_INPUT','source preflight issues');
  const {afterIndex,limit=20,...selection}=parsed.data,{document,command,sourceRef,selectedRanges}=captureSelection(input,selection),items:SourcePreflightIssuePage['items']=[];let total=0;
  for(const issue of selectionIssues(document,command.ordinalRanges)){
    const index=total++;if(index>(afterIndex??-1)&&items.length<limit)items.push({index,issue});
  }
  if(afterIndex!==undefined&&afterIndex>=total)throw new ImportError('INVALID_INPUT','source preflight issue position');
  const last=items.at(-1);
  return freeze(SourcePreflightIssuePageSchema.parse({version:1,sourceRef,selectedRanges,total,items,nextAfterIndex:last&&last.index<total-1?last.index:null,readOnly:true,approval:'not_checked'}));
}

/** Literal matches use the actual stored text, including overlapping matches; selected spans are never concatenated. */
export function searchSourceText(input:SourcePageInput,query:unknown):SourceSearchPage{
  const parsed=SourceSearchQuerySchema.safeParse(query);if(!parsed.success)throw new ImportError('INVALID_INPUT','source text search');
  const {literal,afterIndex,limit=20,...selection}=parsed.data,{document,sourceRef,selectedRanges}=captureSelection(input,selection),items:SourceSearchPage['items']=[];let total=0;
  for(const [rangeIndex,range] of selectedRanges.entries()){
    // Restrict each scan to its selected span, so many tiny ranges cannot repeatedly scan the unselected tail.
    const span=document.text.slice(range.start,range.end);let from=0;
    while(from<=span.length-literal.length){
      const offset=span.indexOf(literal,from);if(offset<0)break;const start=range.start+offset;
      const index=total++,end=start+literal.length;
      if(index>(afterIndex??-1)&&items.length<limit){
        let excerptStart=Math.max(range.start,start-64),excerptEnd=Math.min(range.end,end+64);
        if(!boundary(document.text,excerptStart))excerptStart--;if(!boundary(document.text,excerptEnd))excerptEnd++;
        items.push({index,rangeIndex,start,end,excerpt:{start:excerptStart,end:excerptEnd,text:document.text.slice(excerptStart,excerptEnd)}});
      }
      from=offset+1;
    }
  }
  if(afterIndex!==undefined&&afterIndex>=total)throw new ImportError('INVALID_INPUT','source search page position');
  const last=items.at(-1);
  return freeze(SourceSearchPageSchema.parse({version:1,sourceRef,selectedRanges,literal,total,items,nextAfterIndex:last&&last.index<total-1?last.index:null,readOnly:true,approval:'not_checked'}));
}
