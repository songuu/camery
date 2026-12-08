import type {QualityFinding} from '@camery/script/quality/contracts';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

export function splitsFindingSourcePair(text:string,index:number):boolean{return index>0&&index<text.length&&text.charCodeAt(index-1)>=0xd800&&text.charCodeAt(index-1)<=0xdbff&&text.charCodeAt(index)>=0xdc00&&text.charCodeAt(index)<=0xdfff;}
/** Paths address the original logical review root, never the current native package or a similarly named field. */
export function findingSourceText(root:unknown,finding:QualityFinding,evidenceIndex:number){
  const evidence=finding.evidence[evidenceIndex];
  if(!evidence||evidence.quote===null||evidence.start===null||evidence.end===null)throw new ProjectApplicationError('NOT_FOUND','editorial finding has no text quotation');
  if(!evidence.path.startsWith('/')||/~(?![01])/u.test(evidence.path))throw new ProjectApplicationError('STORAGE_FAILED','editorial finding source pointer');
  let value:unknown=root;
  for(const part of evidence.path.slice(1).split('/').map(item=>item.replace(/~1/g,'/').replace(/~0/g,'~'))){
    if(value===null||typeof value!=='object'||!Object.hasOwn(value,part)||Array.isArray(value)&&!/^(0|[1-9]\d*)$/.test(part))throw new ProjectApplicationError('NOT_FOUND','editorial historical source field');
    value=(value as Record<string,unknown>)[part];
  }
  if(typeof value!=='string')throw new ProjectApplicationError('NOT_FOUND','editorial historical source is not text');
  if(evidence.start>=evidence.end||evidence.end>value.length||evidence.end-evidence.start!==evidence.quote.length||value.slice(evidence.start,evidence.end)!==evidence.quote||splitsFindingSourcePair(value,evidence.start)||splitsFindingSourcePair(value,evidence.end))throw new ProjectApplicationError('STORAGE_FAILED','editorial historical source quotation');
  return {text:value,evidence:{path:evidence.path,start:evidence.start,end:evidence.end,quote:evidence.quote}};
}
