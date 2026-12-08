import {randomBytes} from 'node:crypto';
import {ModelError,type HttpImageUpload} from './types.js';

function invalid():never{throw new ModelError('INVALID_INPUT','bounded image upload','not_sent');}
/** Capture bytes before any async work and encode only the verified local ComfyUI raster-upload contract. */
export function encodeImageUpload(input:HttpImageUpload,maximumBytes:number|undefined):{body:Buffer;contentType:string}{
  if(maximumBytes===undefined)throw new ModelError('UPLOAD_NOT_CONFIGURED','image upload limit','not_sent');
  if(!Number.isSafeInteger(maximumBytes)||maximumBytes<1||maximumBytes>67_108_864)invalid();
  if(!input||typeof input!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(input))||Object.getOwnPropertySymbols(input).length)invalid();
  const descriptors=Object.getOwnPropertyDescriptors(input),keys=Object.keys(descriptors);
  if(keys.length!==3||!['filename','contentType','bytes'].every(key=>Object.hasOwn(descriptors,key))||keys.some(key=>!descriptors[key]!.enumerable||!('value' in descriptors[key]!)))invalid();
  const filename=descriptors['filename']!.value as unknown,mime=descriptors['contentType']!.value as unknown,source=descriptors['bytes']!.value as unknown;
  if(typeof filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$(?![\s\S])/.test(filename)||typeof mime!=='string'||!['image/png','image/jpeg','image/webp'].includes(mime)||!(source instanceof Uint8Array)||source.byteLength===0)invalid();
  if(source.byteLength>maximumBytes)throw new ModelError('REQUEST_LIMIT','image upload bytes','not_sent');
  const suffix=mime==='image/png'?/\.png$/:mime==='image/jpeg'?/\.(jpg|jpeg)$/:/\.webp$/;if(!suffix.test(filename))invalid();
  const bytes=Buffer.from(source);let boundary='';
  for(let attempt=0;attempt<3;attempt++){const candidate='camery-upload-'+randomBytes(18).toString('hex');if(!bytes.includes(Buffer.from(candidate))){boundary=candidate;break;}}
  if(!boundary)invalid();
  const fields=[['type','input'],['subfolder',''],['overwrite','false']].map(([name,value])=>`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join('');
  const prefix=Buffer.from(`${fields}--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`),suffixBytes=Buffer.from(`\r\n--${boundary}--\r\n`);
  return {body:Buffer.concat([prefix,bytes,suffixBytes]),contentType:`multipart/form-data; boundary=${boundary}`};
}
