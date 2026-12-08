import {createHash} from 'node:crypto';
import {freeze} from '@camery/methods';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import type {z} from 'zod';
import type {Pool,PoolClient} from 'pg';

export class GenerationError extends Error{override readonly name='GenerationError';constructor(readonly code:'INVALID_INPUT'|'INPUT_LIMIT'|'CONFLICT'|'NOT_FOUND'|'EXPIRED'|'FENCE_LOST'|'STORAGE_FAILED',readonly context:string){super(`Generation ${code}: ${context}`);}}
export function generationCapture<S extends z.ZodType>(schema:S,input:unknown,bytes:number):z.infer<S>{try{const value=schema.parse(snapshotJson(input,bytes,65536));return freeze(value) as z.infer<S>;}catch(problem){if(problem instanceof GenerationError)throw problem;throw new GenerationError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT','complete generation contract');}}
export function generationDigest(input:unknown,bytes:number){
  // The methods canonicalizer has its own 2 MiB cap. Ledger/workflow contracts must hash their complete declared boundary without truncation.
  try{const value=snapshotJson(input,bytes,65536),sorted=(item:unknown):unknown=>Array.isArray(item)?item.map(sorted):item!==null&&typeof item==='object'?Object.fromEntries(Object.keys(item).sort().map(key=>[key,sorted((item as Record<string,unknown>)[key])])):item;return createHash('sha256').update(JSON.stringify(sorted(value))).digest('hex');}
  catch(problem){if(problem instanceof GenerationError)throw problem;throw new GenerationError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT','complete generation digest boundary');}
}
export async function generationTransaction<T>(pool:Pool,lock:string,run:(client:PoolClient)=>Promise<T>):Promise<T>{
  let client:PoolClient;try{client=await pool.connect();}catch{throw new GenerationError('STORAGE_FAILED','transaction connection');}let broken=false;const onError=()=>{broken=true;};client.on('error',onError);
  try{await client.query('BEGIN');await client.query('SET LOCAL search_path=pg_catalog');await client.query("SET LOCAL lock_timeout='5s'");await client.query("SET LOCAL statement_timeout='30s'");await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[lock]);if(broken)throw new Error('connection');const value=await run(client);if(broken)throw new Error('connection');await client.query('COMMIT');if(broken)throw new Error('commit');return value;}
  catch(problem){try{await client.query('ROLLBACK');}catch{broken=true;}if(problem instanceof GenerationError)throw problem;throw new GenerationError('STORAGE_FAILED','generation transaction');}
  // oxlint-disable-next-line eslint/no-unsafe-finally -- Connection release failures must remain redacted as STORAGE_FAILED.
  finally{client.off('error',onError);try{client.release(broken);}catch{throw new GenerationError('STORAGE_FAILED','transaction release');}}
}
