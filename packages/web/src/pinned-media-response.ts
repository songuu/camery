import {ApiError} from './api.js';

/** Bound the complete original stream before a browser URL exists. MIME and Content-Length never substitute for the SHA. */
export async function readPinnedMediaResponse(response:Response,expected:{bytes:number;sha256:string;mime:string},maximumBytes:number,signal?:AbortSignal):Promise<Blob>{
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  try{
    if(signal?.aborted)throw new ApiError('CANCELLED');if(expected.bytes>maximumBytes)throw new ApiError('INPUT_LIMIT');
    const mime=response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase(),length=response.headers.get('content-length');
    if(response.status!==200||mime!==expected.mime||length!==null&&(!/^[1-9][0-9]{0,8}$(?![\s\S])/.test(length)||Number(length)!==expected.bytes)||!response.body)throw new ApiError('BAD_RESPONSE');
    reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
    for(;;){if(signal?.aborted)throw new ApiError('CANCELLED');const next=await reader.read();if(next.done)break;if(!(next.value instanceof Uint8Array))throw new ApiError('BAD_RESPONSE');size+=next.value.byteLength;if(size>expected.bytes||size>maximumBytes)throw new ApiError('INPUT_LIMIT');chunks.push(new Uint8Array(next.value));}
    if(size!==expected.bytes)throw new ApiError('BAD_RESPONSE');const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    let hash:string;try{hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');}catch{throw new ApiError('HASH_FAILED');}
    if(hash!==expected.sha256)throw new ApiError('BAD_RESPONSE');if(signal?.aborted)throw new ApiError('CANCELLED');return new Blob([bytes],{type:expected.mime});
  }finally{try{if(reader){try{await reader.cancel();}finally{reader.releaseLock();}}else await response.body?.cancel();}catch{/* Closing an aborted stream must preserve the original read error. */}}
}
