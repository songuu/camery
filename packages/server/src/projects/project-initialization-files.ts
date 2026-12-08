import {open} from 'node:fs/promises';
import {ProjectApplicationError} from './intent-contracts.js';
import {InitializationFilePathSchema} from './project-initialization-installer-config.js';
import {captureInitializationRequest,PROJECT_INITIALIZATION_FILE_BYTES} from './project-initialization-request.js';

/** Bound actual bytes from the already opened regular file; a growing file cannot become a truncated command. */
export async function readInitializationFile(path:string,maxBytes:number):Promise<unknown>{
  const parsed=InitializationFilePathSchema.safeParse(path);if(!parsed.success)throw new ProjectApplicationError('INVALID_INPUT','project initialization input path');
  try{const handle=await open(parsed.data,'r');try{const stat=await handle.stat();if(!stat.isFile())throw new ProjectApplicationError('INVALID_INPUT','project initialization regular input file');if(stat.size>maxBytes)throw new ProjectApplicationError('INPUT_LIMIT','project initialization input file');const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:maxBytes,autoClose:false}))chunks.push(chunk as Buffer);const bytes=Buffer.concat(chunks);if(bytes.length===0)throw new ProjectApplicationError('INVALID_INPUT','project initialization empty input file');if(bytes.length>maxBytes)throw new ProjectApplicationError('INPUT_LIMIT','project initialization input file');return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;}finally{await handle.close();}}catch(error){if(error instanceof ProjectApplicationError)throw error;throw new ProjectApplicationError('INVALID_INPUT','project initialization complete UTF-8 input file');}
}
/** Exclusive creation leaves the plan and any existing frozen command untouched; failures never delete a user's path. */
export async function exportInitializationFile(path:string,input:unknown):Promise<void>{
  const parsed=InitializationFilePathSchema.safeParse(path);if(!parsed.success)throw new ProjectApplicationError('INVALID_INPUT','project initialization export path');const request=captureInitializationRequest(input);let bytes:Buffer;try{bytes=Buffer.from(JSON.stringify(request,null,2)+'\n','utf8');}catch{throw new ProjectApplicationError('INVALID_INPUT','project initialization export encoding');}if(bytes.length>PROJECT_INITIALIZATION_FILE_BYTES)throw new ProjectApplicationError('INPUT_LIMIT','project initialization complete export');
  try{const handle=await open(parsed.data,'wx',0o600);try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}}catch{throw new ProjectApplicationError('STORAGE_FAILED','project initialization exclusive export');}
}
