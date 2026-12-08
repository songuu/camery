import {SharedCandidateValuePageSchema,SharedCandidateValueQuerySchema,SharedCandidateValueReferenceSchema} from '@camery/ir/shared-candidates';
import type {SharedCandidateValueQuery,SharedCandidateValueReference} from '@camery/ir/shared-candidates';
import {ApiError,type ApiClient} from './api.js';

const MAX_BYTES=64*1024*1024,CHUNK_BYTES=262144;
interface Context{projectId:string;snapshotRevision:number;writeVersion:number}
function cancelled(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
function sameSelector(left:SharedCandidateValueQuery['left'],right:SharedCandidateValueQuery['left']){return left.kind===right.kind&&(left.kind==='head'||right.kind!=='head'&&left.candidateId===right.candidateId);}
function decode(input:string){
  try{
    const raw=atob(input.replace(/-/g,'+').replace(/_/g,'/')),bytes=Uint8Array.from(raw,char=>char.charCodeAt(0));
    if(btoa(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')!==input)throw new Error();
    return bytes;
  }catch{throw new ApiError('BAD_RESPONSE');}
}
async function verifiedBlob(bytes:Uint8Array<ArrayBuffer>,reference:SharedCandidateValueReference,signal?:AbortSignal,isCurrent?:()=>boolean){
  cancelled(signal,isCurrent);
  if(!globalThis.crypto?.subtle)throw new ApiError('HASH_FAILED');
  let hash:ArrayBuffer;try{hash=await crypto.subtle.digest('SHA-256',bytes);}catch{throw new ApiError('HASH_FAILED');}
  cancelled(signal,isCurrent);
  if(Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('')!==reference.digest||bytes.length!==reference.byteLength)throw new ApiError('BAD_RESPONSE');
  try{const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error();}
  catch{throw new ApiError('BAD_RESPONSE');}
  return new Blob([bytes.buffer],{type:'application/json;charset=utf-8'});
}

/** User-requested complete JSON only. Every page describes the same immutable, already redacted value. */
export async function readSharedCandidateValue(client:Pick<ApiClient,'sharedCandidateValue'>,projectKey:string,context:Context,input:SharedCandidateValueQuery,expected:SharedCandidateValueReference,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<Blob>{
  const parsed=SharedCandidateValueQuerySchema.safeParse(input),reference=SharedCandidateValueReferenceSchema.safeParse(expected);
  if(!parsed.success||!reference.success||parsed.data.cursor!==undefined||parsed.data.expectedDigest!==reference.data.digest||parsed.data.expectedSnapshotRevision!==context.snapshotRevision||parsed.data.expectedWriteVersion!==context.writeVersion)throw new ApiError('INVALID_REQUEST');
  const query=parsed.data,value=reference.data;
  if(value.byteLength>MAX_BYTES)throw new ApiError('INPUT_LIMIT');
  cancelled(signal,isCurrent);
  if(value.encoding==='inline'){
    let bytes:Uint8Array<ArrayBuffer>;
    try{bytes=new TextEncoder().encode(JSON.stringify(value.value,(_key:string,nested:unknown)=>nested!==null&&typeof nested==='object'&&!Array.isArray(nested)?Object.fromEntries(Object.entries(nested).sort(([left],[right])=>left<right?-1:left>right?1:0)):nested));}
    catch{throw new ApiError('BAD_RESPONSE');}
    return verifiedBlob(bytes,value,signal,isCurrent);
  }
  let bytes:Uint8Array<ArrayBuffer>;try{bytes=new Uint8Array(value.byteLength);}catch{throw new ApiError('INPUT_LIMIT');}
  let offset=0,cursor:string|undefined;const cursors=new Set<string>();
  for(let pages=0;pages<4096;pages++){
    cancelled(signal,isCurrent);
    const response=SharedCandidateValuePageSchema.safeParse(await client.sharedCandidateValue(projectKey,{...query,limit:CHUNK_BYTES,...(cursor?{cursor}:{})},signal));
    cancelled(signal,isCurrent);
    if(!response.success)throw new ApiError('BAD_RESPONSE');const page=response.data;
    if(page.projectKey!==projectKey||page.projectId!==context.projectId||page.snapshotRevision!==context.snapshotRevision||page.writeVersion!==context.writeVersion||!sameSelector(page.left,query.left)||!sameSelector(page.right,query.right)||page.side!==query.side||page.collection!==query.collection||page.id!==query.id||page.digest!==value.digest||page.total!==value.byteLength||page.offset!==offset)throw new ApiError('BAD_RESPONSE');
    const chunk=decode(page.data);if(chunk.length===0||chunk.length>CHUNK_BYTES||offset+chunk.length>bytes.length)throw new ApiError('BAD_RESPONSE');
    bytes.set(chunk,offset);offset+=chunk.length;
    if(page.nextCursor===null){if(offset!==bytes.length)throw new ApiError('BAD_RESPONSE');return verifiedBlob(bytes,value,signal,isCurrent);}
    if(offset===bytes.length||cursors.has(page.nextCursor))throw new ApiError('BAD_RESPONSE');
    cursors.add(page.nextCursor);cursor=page.nextCursor;
  }
  throw new ApiError('BAD_RESPONSE');
}
