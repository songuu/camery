import {snapshotJson} from '@camery/methods/json';
import type {SharedCandidateDifference} from '@camery/ir/shared-candidates';

export type CandidateFieldSide={present:false}|{present:true;value:unknown};
export interface CandidateFieldChange{path:string;kind:'add'|'remove'|'replace';before:CandidateFieldSide;after:CandidateFieldSide}
export type CandidateFieldComparison={status:'complete';changes:CandidateFieldChange[]}|{status:'unavailable';reason:'not_loaded'|'limit'|'invalid'};
const MISSING:CandidateFieldSide={present:false};
const present=(value:unknown):CandidateFieldSide=>({present:true,value});
const pointer=(path:string,key:string)=>`${path}/${key.replaceAll('~','~0').replaceAll('/','~1')}`;
const record=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
export const MAX_LOCAL_FIELD_PAIR_BYTES=2_101_248;
export const SHARED_OBJECT_FIELD_PAIR_BYTES=983040;

/** Local presentation only: field paths never become server operation IDs or adoption permissions. */
export function compareSharedCandidateFields(row:SharedCandidateDifference):CandidateFieldComparison{
  if(row.before?.encoding==='base64url-json-utf8'||row.after?.encoding==='base64url-json-utf8')return {status:'unavailable',reason:'not_loaded'};
  return compareLoadedJsonFields(row.before?present(row.before.value):MISSING,row.after?present(row.after.value):MISSING);
}

/** Bounded full-value comparison. Existing shared-object callers retain their original byte budget. */
export function compareLoadedJsonFields(before:CandidateFieldSide,after:CandidateFieldSide,byteBudget=SHARED_OBJECT_FIELD_PAIR_BYTES):CandidateFieldComparison{
  if(!Number.isSafeInteger(byteBudget)||byteBudget<1||byteBudget>MAX_LOCAL_FIELD_PAIR_BYTES)return {status:'unavailable',reason:'invalid'};
  let values:{before:unknown;after:unknown};
  try{values=snapshotJson({before:before.present?before.value:null,after:after.present?after.value:null},byteBudget,131072);}
  catch{return {status:'unavailable',reason:'invalid'};}
  const changes:CandidateFieldChange[]=[],limit=Symbol('field comparison limit');let visited=0;
  const spend=()=>{if(++visited>20000)throw limit;};
  // Whole-value changes still render every descendant and must spend the same local budget.
  const descendants=(value:unknown):void=>{
    if(Array.isArray(value)){for(const child of value){spend();descendants(child);}}
    else if(record(value)){for(const child of Object.values(value)){spend();descendants(child);}}
  };
  const change=(path:string,before:CandidateFieldSide,after:CandidateFieldSide)=>{
    if(changes.length>=1000)throw limit;
    changes.push({path,kind:!before.present?'add':!after.present?'remove':'replace',before,after});
  };
  const visit=(path:string,before:CandidateFieldSide,after:CandidateFieldSide):void=>{
    spend();
    if(!before.present||!after.present){if(before.present)descendants(before.value);if(after.present)descendants(after.value);change(path,before,after);return;}
    const left=before.value,right=after.value;if(left===right)return;
    if(Array.isArray(left)&&Array.isArray(right)){
      for(let index=0;index<Math.max(left.length,right.length);index++)visit(pointer(path,String(index)),index<left.length?present(left[index]):MISSING,index<right.length?present(right[index]):MISSING);
      return;
    }
    if(record(left)&&record(right)){
      const keys=[...new Set([...Object.keys(left),...Object.keys(right)])].sort();
      for(const key of keys)visit(pointer(path,key),Object.prototype.hasOwnProperty.call(left,key)?present(left[key]):MISSING,Object.prototype.hasOwnProperty.call(right,key)?present(right[key]):MISSING);
      return;
    }
    descendants(left);descendants(right);change(path,before,after);
  };
  try{visit('',before.present?present(values.before):MISSING,after.present?present(values.after):MISSING);}
  catch(problem){return {status:'unavailable',reason:problem===limit?'limit':'invalid'};}
  return {status:'complete',changes};
}
