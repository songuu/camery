import {OUTLINE_BYTES,type OutlineOutput} from '@camery/script/outline/contracts';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {compareLoadedJsonFields,type CandidateFieldComparison} from './shared-candidate-field-diff.js';
import {outlineIssueLocation,type OutlineIssueLocation} from './outline-issue-location.js';

export const OUTLINE_FIELD_PAIR_BYTES=OUTLINE_BYTES*2+4096;
export type OutlineFieldPair={status:'loaded';before:OutlineOutput;after:OutlineOutput;fields:CandidateFieldComparison}|{status:'unavailable';reason:'limit'|'invalid'};
/** Compare all captured edits, including incomplete local form values, without approving them as a valid outline. */
export function compareOutlineFields(before:OutlineOutput,after:OutlineOutput):OutlineFieldPair{
  try{
    const left=snapshotJson(before,OUTLINE_BYTES,65536),right=snapshotJson(after,OUTLINE_BYTES,65536);
    if(left===null||typeof left!=='object'||Array.isArray(left)||right===null||typeof right!=='object'||Array.isArray(right))return {status:'unavailable',reason:'invalid'};
    return {status:'loaded',before:left,after:right,fields:compareLoadedJsonFields({present:true,value:left},{present:true,value:right},OUTLINE_FIELD_PAIR_BYTES)};
  }catch(problem){return {status:'unavailable',reason:problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'limit':'invalid'};}
}
/** Decode only the comparator's actual JSON Pointer; known editor markers still own location semantics. */
export function outlineFieldLocation(output:OutlineOutput,pointer:string):OutlineIssueLocation|null{
  if(pointer.length===0||pointer.length>2048||!pointer.startsWith('/')||/~(?![01])/u.test(pointer))return null;
  const parts=pointer.slice(1).split('/').map(value=>value.replaceAll('~1','/').replaceAll('~0','~'));
  if(parts.some(value=>!/^(?:[A-Za-z][A-Za-z0-9]*|0|[1-9][0-9]*)$/.test(value)))return null;
  try{return outlineIssueLocation(output,parts.join('.'));}catch{return null;}
}
