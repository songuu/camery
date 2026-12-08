import {object,responseJson,name} from '../json.js';
import {ModelError,type CallContext,type HttpTransport,type HttpImageUpload} from '../types.js';
import type {ComfyDownload} from './comfy.js';

const MAX_BYTES=67_108_864;
function filename(value:unknown):asserts value is string{
  if(typeof value!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$(?![\s\S])/.test(value))throw new ModelError('INVALID_INPUT','comfy input filename','not_sent');
}
function call(input:CallContext):CallContext{
  const result=Object.freeze({tenantId:input.tenantId,connectionId:input.connectionId,modeDigest:input.modeDigest,idempotencyKey:input.idempotencyKey,signal:input.signal});
  name(result.tenantId,'comfy input tenant');name(result.connectionId,'comfy input connection');name(result.idempotencyKey,'comfy input identity');
  if(!/^[a-f0-9]{64}$(?![\s\S])/.test(result.modeDigest)||!(result.signal instanceof AbortSignal))throw new ModelError('INVALID_INPUT','comfy input context','not_sent');
  if(result.signal.aborted)throw new ModelError('ABORTED','comfy input transfer','not_sent');return result;
}
/** The installed server's /upload/image and untransformed /view input contract. No rename/overwrite fallback. */
export class ComfyImageInputs{
  private readonly exchange:HttpTransport['exchange'];
  constructor(transport:HttpTransport){this.exchange=transport.exchange.bind(transport);}
  async read(inputName:string,original:CallContext):Promise<ComfyDownload|null>{
    filename(inputName);const context=call(original),query=new URLSearchParams({filename:inputName,subfolder:'',type:'input'});
    const reply=await this.exchange({method:'GET',path:`/view?${query.toString()}`,effect:'read',responseType:'bytes'},context);
    if(reply.status===404)return null;if(reply.status<200||reply.status>=300)responseJson(reply,'comfy input read','read');
    if(reply.body.kind!=='bytes'||typeof reply.body.base64!=='string'||reply.body.base64.length>Math.ceil(MAX_BYTES/3)*4)throw new ModelError('INVALID_RESPONSE','comfy input bytes','not_applicable');
    const bytes=Buffer.from(reply.body.base64,'base64');if(bytes.length===0||bytes.length>MAX_BYTES||bytes.toString('base64')!==reply.body.base64)throw new ModelError('INVALID_RESPONSE','comfy input bytes','not_applicable');
    return {bytes:new Uint8Array(bytes),contentType:reply.contentType};
  }
  async upload(input:HttpImageUpload,original:CallContext):Promise<void>{
    const context=call(original);filename(input.filename);
    if(!(input.bytes instanceof Uint8Array)||input.bytes.byteLength===0||input.bytes.byteLength>MAX_BYTES||!['image/png','image/jpeg','image/webp'].includes(input.contentType))throw new ModelError('INVALID_INPUT','comfy input upload','not_sent');
    const captured={filename:input.filename,contentType:input.contentType,bytes:new Uint8Array(input.bytes)};
    const value=object(responseJson(await this.exchange({method:'POST',path:'/upload/image',imageUpload:captured,effect:'submit',responseType:'json'},context),'comfy input upload','submit'),'comfy input upload','unknown');
    // New server versions may attach asset metadata; it never changes the original frozen filename supplied to workflow nodes.
    if(value['name']!==captured.filename||value['subfolder']!==''||value['type']!=='input')throw new ModelError('INPUT_RENAMED','comfy input upload identity','unknown');
  }
}
