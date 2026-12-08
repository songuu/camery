import {createHash} from 'node:crypto';
import {z} from 'zod';
import {freeze} from '@camery/methods';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {SharedCandidateDifferenceSchema,SharedCandidateValueQuerySchema,SharedCandidateValuePageSchema} from '@camery/ir/shared-candidates';
import type {SharedCandidateValueReference} from '@camery/ir/shared-candidates';
import type {VersionDifference} from '@camery/versioning';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand} from './project-command-data.js';
import {redactReadObject} from './read-projection.js';
import {encodeReadCursor,decodeReadCursor} from './read-cursor.js';

const BODY_BYTES=983040-256,INLINE_BYTES=16384;
export interface SharedValueContext{projectKey:string;projectId:string;snapshotRevision:number;writeVersion:number}
/** Call only with validated native data. Redaction precedes every digest and byte count, including deferred values. */
export function sharedValueBytes(collection:string,value:Record<string,unknown>){
  const projected=redactReadObject(collection,value);
  // JSONB and schema parsing reorder keys differently. Both references and chunks use the same sorted-key JSON, preserving array order.
  const serialized=JSON.stringify(projected,(_key:string,nested:unknown)=>nested!==null&&typeof nested==='object'&&!Array.isArray(nested)?Object.fromEntries(Object.entries(nested).sort(([left],[right])=>left<right?-1:left>right?1:0)):nested),bytes=Buffer.from(serialized,'utf8');
  return {value:JSON.parse(serialized) as Record<string,unknown>,bytes,digest:createHash('sha256').update(bytes).digest('hex')};
}
function reference(collection:string,value:Record<string,unknown>|null):SharedCandidateValueReference|null{
  if(value===null)return null;const data=sharedValueBytes(collection,value),body={digest:data.digest,byteLength:data.bytes.length};
  return data.bytes.length<=INLINE_BYTES?{encoding:'inline',value:data.value,...body}:{encoding:'base64url-json-utf8',...body};
}
export function projectSharedDifference(row:VersionDifference){return SharedCandidateDifferenceSchema.parse({...row,before:reference(row.collection,row.before),after:reference(row.collection,row.after)});}

/** Find the largest complete prefix that fits. Binary search avoids repeatedly serializing every oversized prefix. */
export function fitSharedRows<S extends z.ZodType,T>(schema:S,rows:readonly T[],build:(items:T[])=>unknown):z.infer<S>{
  const render=(count:number):z.infer<S>|null=>{
    let captured:unknown;try{captured=snapshotJson(build(rows.slice(0,count)),BODY_BYTES,131072);}
    catch(error){if(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT')return null;throw new ProjectApplicationError('STORAGE_FAILED','shared candidate response boundary');}
    const parsed=schema.safeParse(captured);if(!parsed.success)throw new ProjectApplicationError('STORAGE_FAILED','shared candidate response shape');return freeze(parsed.data) as z.infer<S>;
  };
  const whole=render(rows.length);if(whole!==null)return whole;let low=1,high=rows.length-1,best:z.infer<S>|null=null;
  while(low<=high){const middle=Math.floor((low+high)/2),result=render(middle);if(result===null)high=middle-1;else{best=result;low=middle+1;}}
  if(best===null)throw new ProjectApplicationError('INPUT_LIMIT','shared candidate complete row');return best;
}

/** Immutable JSON UTF-8 bytes can span pages at any byte boundary because the wire representation is base64url. */
export function sharedValuePage(input:{context:SharedValueContext;authority:unknown;query:unknown;value:Record<string,unknown>}){
  const query=captureProjectCommand(SharedCandidateValueQuerySchema,input.query,'shared candidate value query',16384),{context}=input;
  if(query.expectedSnapshotRevision!==context.snapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','shared candidate value context');
  if(query.expectedWriteVersion!==context.writeVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','shared candidate value context');
  const data=sharedValueBytes(query.collection,input.value);if(data.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','shared candidate value digest');
  const binding={kind:'shared-candidate-value',authority:input.authority,context,left:query.left,right:query.right,side:query.side,collection:query.collection,id:query.id,digest:data.digest,total:data.bytes.length};
  const offset=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({offset:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)})).offset:0;
  if(offset>=data.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','shared candidate value cursor offset');
  const end=Math.min(offset+(query.limit??65536),data.bytes.length),result={contractVersion:2,...context,left:query.left,right:query.right,side:query.side,collection:query.collection,id:query.id,encoding:'base64url-json-utf8',digest:data.digest,total:data.bytes.length,offset,data:data.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<data.bytes.length?encodeReadCursor(binding,{offset:end}):null};
  return captureProjectCommand(SharedCandidateValuePageSchema,result,'shared candidate value response',BODY_BYTES);
}
