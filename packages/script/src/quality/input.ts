import type {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {QualityError} from './errors.js';
export function captureQuality<S extends z.ZodType>(schema:S,input:unknown,operation:string,maxBytes:number):z.infer<S>{
  let own:QualityError|undefined;try{const result=schema.safeParse(snapshotJson(input,maxBytes,65536));if(result.success)return result.data;own=new QualityError('INVALID_INPUT',operation,result.error.issues[0]!.path.join('.')||'$');throw own;}
  catch(error){if(own&&error===own)throw own;let limit=false;try{limit=error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT';}catch{/* Unknown prototypes cannot supply public diagnostics. */}throw new QualityError(limit?'INPUT_LIMIT':'INVALID_INPUT',operation,'$');}
}
export function freezeQuality<T>(value:T):T{if(value&&typeof value==='object'){for(const child of Object.values(value))freezeQuality(child);Object.freeze(value);}return value;}
