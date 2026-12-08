import {EditorialValueQuerySchema,EditorialValuePageSchema} from '@camery/ir/editorial-review';
import type {EditorialValueQuery} from '@camery/ir/editorial-review';
import {SharedCandidateValueReferenceSchema,type SharedCandidateValueReference} from '@camery/ir/shared-candidates';
import {ApiError,type ApiClient} from './api.js';

const MAX_BYTES=64*1024*1024,CHUNK_BYTES=262144;
function active(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
function decode(input:string){try{const raw=atob(input.replace(/-/g,'+').replace(/_/g,'/'));if(btoa(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')!==input)throw new Error();return Uint8Array.from(raw,char=>char.charCodeAt(0));}catch{throw new ApiError('BAD_RESPONSE');}}
async function finish(bytes:Uint8Array<ArrayBuffer>,reference:SharedCandidateValueReference,signal?:AbortSignal,isCurrent?:()=>boolean){
  active(signal,isCurrent);if(!globalThis.crypto?.subtle)throw new ApiError('HASH_FAILED');let digest:ArrayBuffer;try{digest=await crypto.subtle.digest('SHA-256',bytes);}catch{throw new ApiError('HASH_FAILED');}active(signal,isCurrent);
  if(bytes.length!==reference.byteLength||Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')!==reference.digest)throw new ApiError('BAD_RESPONSE');
  try{const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error();}catch{throw new ApiError('BAD_RESPONSE');}
  return new Blob([bytes.buffer],{type:'application/json;charset=utf-8'});
}
/** Explicit complete-record export. Downloading an issue is not a human disposition or a completed review. */
export async function readEditorialValue(client:Pick<ApiClient,'editorialValue'>,projectKey:string,tenantId:string,input:EditorialValueQuery,expected:SharedCandidateValueReference,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<Blob>{
  const parsed=EditorialValueQuerySchema.safeParse(input),reference=SharedCandidateValueReferenceSchema.safeParse(expected);
  if(!parsed.success||!reference.success||parsed.data.cursor!==undefined||parsed.data.expectedDigest!==reference.data.digest)throw new ApiError('INVALID_REQUEST');const query=parsed.data,value=reference.data;
  if(value.byteLength>MAX_BYTES)throw new ApiError('INPUT_LIMIT');active(signal,isCurrent);
  if(value.encoding==='inline'){
    let bytes:Uint8Array<ArrayBuffer>;try{bytes=new TextEncoder().encode(JSON.stringify(value.value,(_key:string,nested:unknown)=>nested!==null&&typeof nested==='object'&&!Array.isArray(nested)?Object.fromEntries(Object.entries(nested).sort(([left],[right])=>left<right?-1:left>right?1:0)):nested));}catch{throw new ApiError('BAD_RESPONSE');}
    return finish(bytes,value,signal,isCurrent);
  }
  let bytes:Uint8Array<ArrayBuffer>;try{bytes=new Uint8Array(value.byteLength);}catch{throw new ApiError('INPUT_LIMIT');}
  let offset=0,cursor:string|undefined;const seen=new Set<string>();
  for(let pages=0;pages<4096;pages++){
    active(signal,isCurrent);const parsedPage=EditorialValuePageSchema.safeParse(await client.editorialValue(projectKey,{...query,limit:CHUNK_BYTES,...(cursor?{cursor}:{})},tenantId,signal));active(signal,isCurrent);
    if(!parsedPage.success)throw new ApiError('BAD_RESPONSE');const page=parsedPage.data;
    if(page.tenantId!==tenantId||page.projectKey!==projectKey||page.kind!==query.kind||page.runId!==query.runId||page.reportDigest!==query.expectedReportDigest||page.sliceDigest!==query.expectedSliceDigest||page.section!==query.section||page.cycle!==(query.cycle??null)||page.phase!==(query.phase??null)||page.batchIndex!==(query.batchIndex??null)||page.index!==query.index||page.digest!==value.digest||page.total!==value.byteLength||page.offset!==offset)throw new ApiError('BAD_RESPONSE');
    const chunk=decode(page.data);if(chunk.length===0||chunk.length>CHUNK_BYTES||offset+chunk.length>bytes.length)throw new ApiError('BAD_RESPONSE');bytes.set(chunk,offset);offset+=chunk.length;
    if(page.nextCursor===null){if(offset!==bytes.length)throw new ApiError('BAD_RESPONSE');return finish(bytes,value,signal,isCurrent);}
    if(offset===bytes.length||seen.has(page.nextCursor))throw new ApiError('BAD_RESPONSE');seen.add(page.nextCursor);cursor=page.nextCursor;
  }
  throw new ApiError('BAD_RESPONSE');
}
