import type {FormalScriptExportHeader} from '@camery/ir/formal-script';
import {ApiError,type ApiClient} from './api.js';

type Source=Pick<FormalScriptExportHeader,'projectKey'|'projectId'|'packageId'|'schemaVersion'|'snapshotRevision'|'writeVersion'>;
/** Accumulate the one complete fixed native episode; no partial text is offered as an export. */
export async function readFormalScriptDocument(client:Pick<ApiClient,'formalScriptExportHeader'|'formalScriptExportValue'>,projectId:string,tenantId:string,userId:string,source:Source,episode:FormalScriptExportHeader['episode'],signal:AbortSignal,isCurrent:()=>boolean,format:FormalScriptExportHeader['format']='utf8_txt'):Promise<{blob:Blob;header:FormalScriptExportHeader}>{
  const active=()=>{if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');};active();
  const query={expectedSnapshotRevision:source.snapshotRevision,expectedWriteVersion:source.writeVersion,episodeId:episode.id,episodeVersion:episode.version,...(format==='utf8_csv'?{format:'utf8_csv' as const}:{})},header=await client.formalScriptExportHeader(projectId,query,source.projectId,tenantId,userId,signal);active();
  const sameSource=(value:Source)=>value.projectKey===source.projectKey&&value.projectId===source.projectId&&value.packageId===source.packageId&&value.schemaVersion===source.schemaVersion&&value.snapshotRevision===source.snapshotRevision&&value.writeVersion===source.writeVersion;
  if(header.format!==format||source.projectKey!==projectId||!sameSource(header)||header.episode.id!==episode.id||header.episode.version!==episode.version||header.episode.title!==episode.title||header.episode.orderKey!==episode.orderKey||header.episode.targetSeconds!==episode.targetSeconds||header.episode.sceneCount!==episode.sceneCount||header.episode.lineCount!==episode.lineCount||header.episode.ledgerCount!==episode.ledgerCount)throw new ApiError('BAD_RESPONSE');
  if(header.byteLength>8388608)throw new ApiError('INPUT_LIMIT');let bytes:Uint8Array<ArrayBuffer>;try{bytes=new Uint8Array(header.byteLength);}catch{throw new ApiError('INPUT_LIMIT');}
  let cursor:string|undefined,offset=0;const seen=new Set<string>();
  for(let index=0;index<32;index++){
    active();const page=await client.formalScriptExportValue(projectId,{...query,expectedDigest:header.digest,expectedByteLength:header.byteLength,...(cursor?{cursor}:{})},source.projectId,tenantId,userId,signal);active();
    if(!sameSource(page)||page.offset!==offset||page.total!==bytes.length||page.digest!==header.digest)throw new ApiError('BAD_RESPONSE');
    let chunk:Uint8Array<ArrayBuffer>;try{const raw=atob(page.data.replace(/-/g,'+').replace(/_/g,'/'));if(btoa(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')!==page.data)throw new Error();chunk=Uint8Array.from(raw,char=>char.charCodeAt(0));}catch{throw new ApiError('BAD_RESPONSE');}
    if(chunk.length===0||chunk.length>262144||offset+chunk.length>bytes.length)throw new ApiError('BAD_RESPONSE');bytes.set(chunk,offset);offset+=chunk.length;
    if(page.nextCursor===null){
      if(offset!==bytes.length)throw new ApiError('BAD_RESPONSE');active();if(!globalThis.crypto?.subtle)throw new ApiError('HASH_FAILED');let digest:ArrayBuffer;try{digest=await crypto.subtle.digest('SHA-256',bytes);}catch{throw new ApiError('HASH_FAILED');}active();
      if(Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')!==header.digest)throw new ApiError('BAD_RESPONSE');try{new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{throw new ApiError('BAD_RESPONSE');}active();return {blob:new Blob([bytes.buffer],{type:format==='utf8_csv'?'text/csv;charset=utf-8':'text/plain;charset=utf-8'}),header};
    }
    if(offset===bytes.length||seen.has(page.nextCursor))throw new ApiError('BAD_RESPONSE');seen.add(page.nextCursor);cursor=page.nextCursor;
  }
  throw new ApiError('INPUT_LIMIT');
}

/** Compatibility entry for existing TXT callers. */
export const readFormalScriptTextDocument=readFormalScriptDocument;
