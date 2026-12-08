import {SharedCandidateDifferenceSchema,type SharedCandidateDifference,type SharedCandidateCompareSelector} from '@camery/ir/shared-candidates';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError,type ApiClient} from './api.js';
import {readSharedCandidateValue} from './shared-candidate-download.js';
import {compareLoadedJsonFields,SHARED_OBJECT_FIELD_PAIR_BYTES,type CandidateFieldSide,type CandidateFieldComparison} from './shared-candidate-field-diff.js';

interface Context{projectId:string;snapshotRevision:number;writeVersion:number}
export interface CandidateObjectPair{before:CandidateFieldSide;after:CandidateFieldSide}
type CandidateObjectRead=({status:'complete'}&CandidateObjectPair)|{status:'unavailable';reason:'limit'};
/** Load complete immutable sides without changing the original deferred row or its adoption semantics. */
export async function readSharedCandidateObjectPair(client:ApiClient,projectKey:string,context:Context,pair:{left:SharedCandidateCompareSelector;right:SharedCandidateCompareSelector},input:SharedCandidateDifference,signal:AbortSignal,isCurrent:()=>boolean):Promise<CandidateObjectRead>{
  const active=()=>{if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');};active();let row:SharedCandidateDifference;
  try{row=SharedCandidateDifferenceSchema.parse(snapshotJson(input,SHARED_OBJECT_FIELD_PAIR_BYTES,131072));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')return {status:'unavailable',reason:'limit'};throw new ApiError('BAD_RESPONSE');}
  // Include the pair envelope and absent-side nulls before issuing any chunk reads.
  if(BigInt(row.before?.byteLength??4)+BigInt(row.after?.byteLength??4)+32n>BigInt(SHARED_OBJECT_FIELD_PAIR_BYTES))return {status:'unavailable',reason:'limit'};
  const read=async(side:'before'|'after'):Promise<CandidateFieldSide>=>{
    active();const reference=row[side];if(reference===null)return {present:false};
    const blob=await readSharedCandidateValue(client,projectKey,context,{expectedSnapshotRevision:context.snapshotRevision,expectedWriteVersion:context.writeVersion,...pair,side,collection:row.collection,id:row.id,expectedDigest:reference.digest},reference,signal,isCurrent);active();
    let value:unknown;try{value=JSON.parse(await blob.text());}catch{throw new ApiError('BAD_RESPONSE');}active();
    if(value===null||typeof value!=='object'||Array.isArray(value))throw new ApiError('BAD_RESPONSE');return {present:true,value};
  };
  const before=await read('before'),after=await read('after');active();return {status:'complete',before,after};
}

/** Retain the field-only API for callers that do not need the complete creative statement. */
export async function readSharedCandidateFieldComparison(client:ApiClient,projectKey:string,context:Context,pair:{left:SharedCandidateCompareSelector;right:SharedCandidateCompareSelector},input:SharedCandidateDifference,signal:AbortSignal,isCurrent:()=>boolean):Promise<CandidateFieldComparison>{
  const objects=await readSharedCandidateObjectPair(client,projectKey,context,pair,input,signal,isCurrent);
  if(objects.status==='unavailable')return objects;
  const result=compareLoadedJsonFields(objects.before,objects.after);if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');return result;
}
