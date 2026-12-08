import {snapshotJson} from '@camery/methods/json';
import {CREW_ISSUE_RECORD_BYTES,CrewIssuesValueQuerySchema,CrewIssuesValuePageSchema,type CrewIssuesValueQuery} from '@camery/ir/crew-issues';
import {SharedCandidateValueReferenceSchema,type SharedCandidateValueReference} from '@camery/ir/shared-candidates';
import {ApiError,type ApiClient} from './api.js';

const CHUNK_BYTES=262144;
function current(signal?:AbortSignal,isCurrent?:()=>boolean){if(signal?.aborted||isCurrent&&!isCurrent())throw new ApiError('CANCELLED');}
function decode(data:string):Uint8Array<ArrayBuffer>{try{const binary=atob(data.replace(/-/g,'+').replace(/_/g,'/'));if(btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')!==data)throw new Error();return Uint8Array.from(binary,char=>char.charCodeAt(0));}catch{throw new ApiError('BAD_RESPONSE');}}
async function finish(bytes:Uint8Array<ArrayBuffer>,reference:SharedCandidateValueReference,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<{blob:Blob;value:Record<string,unknown>}>{
  current(signal,isCurrent);if(!globalThis.crypto?.subtle)throw new ApiError('HASH_FAILED');let digest:ArrayBuffer;try{digest=await crypto.subtle.digest('SHA-256',bytes);}catch{throw new ApiError('HASH_FAILED');}current(signal,isCurrent);
  if(bytes.length!==reference.byteLength||Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')!==reference.digest)throw new ApiError('BAD_RESPONSE');
  let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error();}catch{throw new ApiError('BAD_RESPONSE');}
  return {blob:new Blob([bytes.buffer],{type:'application/json;charset=utf-8'}),value:value as Record<string,unknown>};
}
/** Keep the complete original JSON bytes; metadata and native issue validation remain explicit in the reader. */
export async function readCrewIssueValue(client:Pick<ApiClient,'crewIssuesValue'>,projectKey:string,tenantId:string,userId:string,input:CrewIssuesValueQuery,expected:SharedCandidateValueReference,signal?:AbortSignal,isCurrent?:()=>boolean):Promise<{blob:Blob;value:Record<string,unknown>}>{
  let copied:unknown,referenceCopy:unknown;try{copied=snapshotJson(input,32768);referenceCopy=snapshotJson(expected,CREW_ISSUE_RECORD_BYTES);}catch{throw new ApiError('INVALID_REQUEST');}
  const parsed=CrewIssuesValueQuerySchema.safeParse(copied),reference=SharedCandidateValueReferenceSchema.safeParse(referenceCopy);if(!parsed.success||!reference.success||parsed.data.cursor!==undefined||parsed.data.expectedIssueDigest!==reference.data.digest)throw new ApiError('INVALID_REQUEST');
  const query=parsed.data,ref=reference.data;if(ref.byteLength>CREW_ISSUE_RECORD_BYTES)throw new ApiError('INPUT_LIMIT');current(signal,isCurrent);
  if(ref.encoding==='inline'){
    let bytes:Uint8Array<ArrayBuffer>;try{bytes=new TextEncoder().encode(JSON.stringify(ref.value,(_key:string,value:unknown)=>value!==null&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).sort(([left],[right])=>left<right?-1:left>right?1:0)):value));}catch{throw new ApiError('BAD_RESPONSE');}
    if(bytes.length>CREW_ISSUE_RECORD_BYTES)throw new ApiError('INPUT_LIMIT');return finish(bytes,ref,signal,isCurrent);
  }
  let bytes:Uint8Array<ArrayBuffer>;try{bytes=new Uint8Array(ref.byteLength);}catch{throw new ApiError('INPUT_LIMIT');}let offset=0,cursor:string|undefined;const seen=new Set<string>();
  for(let part=0;part<4096;part++){
    current(signal,isCurrent);const parsedPage=CrewIssuesValuePageSchema.safeParse(await client.crewIssuesValue(projectKey,{...query,limit:CHUNK_BYTES,...(cursor?{cursor}:{})},tenantId,userId,signal));current(signal,isCurrent);if(!parsedPage.success)throw new ApiError('BAD_RESPONSE');const page=parsedPage.data;
    if(page.tenantId!==tenantId||page.projectKey!==projectKey||page.subjectId!==userId||page.taskId!==query.taskId||page.treeId!==query.expectedTreeId||page.catalogDigest!==query.expectedCatalogDigest||page.issueId!==query.issueId||page.digest!==query.expectedIssueDigest||page.total!==ref.byteLength||page.offset!==offset)throw new ApiError('BAD_RESPONSE');
    const chunk=decode(page.data);if(chunk.length===0||chunk.length>CHUNK_BYTES||offset+chunk.length>bytes.length)throw new ApiError('BAD_RESPONSE');bytes.set(chunk,offset);offset+=chunk.length;
    if(page.nextCursor===null){if(offset!==bytes.length)throw new ApiError('BAD_RESPONSE');return finish(bytes,ref,signal,isCurrent);}if(offset===bytes.length||seen.has(page.nextCursor))throw new ApiError('BAD_RESPONSE');seen.add(page.nextCursor);cursor=page.nextCursor;
  }
  throw new ApiError('BAD_RESPONSE');
}
