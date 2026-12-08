import {snapshotJson} from '@camery/methods/json';
import {TREND_ARCHIVE_EXPORT_BYTES,TrendArchiveValueQuerySchema,TrendArchiveValuePageSchema,type TrendArchiveValueQuery} from '@camery/ir/trend-archive';
import {SharedCandidateValueReferenceSchema,type SharedCandidateValueReference} from '@camery/ir/shared-candidates';
import {ApiError,type ApiClient} from './api.js';

const CHUNK_BYTES=262144;
function active(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
function decode(input:string):Uint8Array<ArrayBuffer>{try{const raw=atob(input.replace(/-/g,'+').replace(/_/g,'/'));if(btoa(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')!==input)throw new Error();return Uint8Array.from(raw,char=>char.charCodeAt(0));}catch{throw new ApiError('BAD_RESPONSE');}}
async function finish(bytes:Uint8Array<ArrayBuffer>,reference:SharedCandidateValueReference,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<Blob>{
  active(signal,isCurrent);if(!globalThis.crypto?.subtle)throw new ApiError('HASH_FAILED');let digest:ArrayBuffer;try{digest=await crypto.subtle.digest('SHA-256',bytes);}catch{throw new ApiError('HASH_FAILED');}active(signal,isCurrent);
  if(bytes.length!==reference.byteLength||Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')!==reference.digest)throw new ApiError('BAD_RESPONSE');
  try{const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error();}catch{throw new ApiError('BAD_RESPONSE');}
  return new Blob([bytes.buffer],{type:'application/json;charset=utf-8'});
}
/** Read one exact owner-scoped archived value, preserving the full offline-export wrapper budget. */
export async function readTrendArchiveValue(client:Pick<ApiClient,'trendArchiveValue'>,projectKey:string,tenantId:string,userId:string,input:TrendArchiveValueQuery,expected:SharedCandidateValueReference,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<Blob>{
  let copied:unknown;try{copied=snapshotJson(input,32768,131072);}catch{throw new ApiError('INVALID_REQUEST');}
  const parsed=TrendArchiveValueQuerySchema.safeParse(copied),reference=SharedCandidateValueReferenceSchema.safeParse(expected);
  if(!parsed.success||!reference.success||parsed.data.cursor!==undefined||parsed.data.expectedDigest!==reference.data.digest)throw new ApiError('INVALID_REQUEST');const query=parsed.data,value=reference.data;
  if(value.byteLength>TREND_ARCHIVE_EXPORT_BYTES)throw new ApiError('INPUT_LIMIT');active(signal,isCurrent);
  if(value.encoding==='inline'){
    let bytes:Uint8Array<ArrayBuffer>;try{bytes=new TextEncoder().encode(JSON.stringify(value.value,(_key:string,nested:unknown)=>nested!==null&&typeof nested==='object'&&!Array.isArray(nested)?Object.fromEntries(Object.entries(nested).sort(([left],[right])=>left<right?-1:left>right?1:0)):nested));}catch{throw new ApiError('BAD_RESPONSE');}return finish(bytes,value,signal,isCurrent);
  }
  let bytes:Uint8Array<ArrayBuffer>;try{bytes=new Uint8Array(value.byteLength);}catch{throw new ApiError('INPUT_LIMIT');}
  let offset=0,cursor:string|undefined;const seen=new Set<string>();
  for(let pageNumber=0;pageNumber<4096;pageNumber++){
    active(signal,isCurrent);const parsedPage=TrendArchiveValuePageSchema.safeParse(await client.trendArchiveValue(projectKey,{...query,limit:CHUNK_BYTES,...(cursor?{cursor}:{})},tenantId,userId,signal));active(signal,isCurrent);if(!parsedPage.success)throw new ApiError('BAD_RESPONSE');const page=parsedPage.data;
    if(page.tenantId!==tenantId||page.projectKey!==projectKey||page.subjectId!==userId||page.taskId!==query.taskId||page.reportId!==query.reportId||page.reportDigest!==query.expectedReportDigest||page.section!==query.section||page.mechanismIndex!==(query.mechanismIndex??null)||page.matchIndex!==(query.matchIndex??null)||page.sliceDigest!==query.expectedSliceDigest||page.index!==query.index||page.digest!==value.digest||page.total!==value.byteLength||page.offset!==offset)throw new ApiError('BAD_RESPONSE');
    const chunk=decode(page.data);if(chunk.length===0||chunk.length>CHUNK_BYTES||offset+chunk.length>bytes.length)throw new ApiError('BAD_RESPONSE');bytes.set(chunk,offset);offset+=chunk.length;
    if(page.nextCursor===null){if(offset!==bytes.length)throw new ApiError('BAD_RESPONSE');return finish(bytes,value,signal,isCurrent);}if(offset===bytes.length||seen.has(page.nextCursor))throw new ApiError('BAD_RESPONSE');seen.add(page.nextCursor);cursor=page.nextCursor;
  }
  throw new ApiError('BAD_RESPONSE');
}
