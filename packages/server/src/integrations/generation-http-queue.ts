import {ModelError,type HttpTransport,type HttpRequest,type CallContext} from '@camery/model-modes';
import {snapshotJson} from '@camery/methods/json';

/** Process-local HTTP backpressure shared by the paid lane and archive lane. Persistent job capacity remains a separate SQL permit. */
export function queueGenerationTransport(transport:HttpTransport,limits:{maxInFlight:number;maxRequestBytes:number;maxUploadBytes:number}){
  const exchange=transport.exchange.bind(transport),maximum=limits.maxInFlight,requestBytes=limits.maxRequestBytes,uploadBytes=limits.maxUploadBytes;let active=0;
  type Waiter={signal:AbortSignal;abort:()=>void;resolve:(release:()=>void)=>void;reject:(error:unknown)=>void};const normal:Waiter[]=[],archive:Waiter[]=[];
  const aborted=()=>new ModelError('ABORTED','generation local HTTP queue','not_sent');
  function drain(){while(active<maximum){const waiter=normal.shift()??archive.shift();if(!waiter)return;waiter.signal.removeEventListener('abort',waiter.abort);if(waiter.signal.aborted){waiter.reject(aborted());continue;}active++;let released=false;waiter.resolve(()=>{if(released)return;released=true;active--;drain();});}}
  function acquire(signal:AbortSignal,low:boolean){if(signal.aborted)return Promise.reject(aborted());if(normal.length+archive.length>=128)return Promise.reject(new ModelError('LOCAL_QUEUE_LIMIT','generation bounded HTTP queue','not_sent'));return new Promise<()=>void>((resolve,reject)=>{const queue=low?archive:normal,waiter:Waiter={signal,resolve,reject,abort:()=>{const index=queue.indexOf(waiter);if(index>=0){queue.splice(index,1);reject(aborted());}}};queue.push(waiter);signal.addEventListener('abort',waiter.abort,{once:true});if(signal.aborted)waiter.abort();drain();});}
  return async(request:HttpRequest,original:CallContext,low=false)=>{
    // Preserve exact bytes/metadata before waiting; callers may reuse their own mutable request objects after invoking exchange.
    const context=Object.freeze({tenantId:original.tenantId,connectionId:original.connectionId,modeDigest:original.modeDigest,idempotencyKey:original.idempotencyKey,signal:original.signal});if(!(context.signal instanceof AbortSignal))throw new ModelError('INVALID_INPUT','generation queued call signal','not_sent');
    let captured:HttpRequest;try{const metadata=snapshotJson({method:request.method,path:request.path,effect:request.effect,responseType:request.responseType,...(request.body!==undefined?{body:request.body}:{})},requestBytes+8192,65536) as HttpRequest;captured=metadata;if(request.imageUpload){const image=request.imageUpload;if(!(image.bytes instanceof Uint8Array)||image.bytes.byteLength===0||image.bytes.byteLength>uploadBytes)throw new ModelError('REQUEST_LIMIT','generation queued image upload','not_sent');captured={...metadata,imageUpload:{filename:image.filename,contentType:image.contentType,bytes:new Uint8Array(image.bytes)}};}}catch(problem){if(problem instanceof ModelError)throw problem;throw new ModelError('INVALID_INPUT','complete generation queued request','not_sent');}
    const release=await acquire(context.signal,low);try{return await exchange(captured,context);}finally{release();}
  };
}
