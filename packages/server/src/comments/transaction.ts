import type {Pool,PoolClient} from 'pg';
import {LineCommentError} from './contracts.js';

export async function commentTransaction<T>(pool:Pool,operation:string,readOnly:boolean,lockKey:string|null,run:(client:PoolClient)=>Promise<T>):Promise<T>{
  let client:PoolClient;try{client=await pool.connect();}catch{throw new LineCommentError('STORAGE_FAILED',operation+' connection');}
  let destroyed=false;const onError=()=>{destroyed=true;};client.on('error',onError);
  const connected=()=>{if(destroyed)throw new LineCommentError('STORAGE_FAILED',operation+' connection');};
  try{
    await client.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN ISOLATION LEVEL READ COMMITTED');connected();
    await client.query('SET LOCAL search_path=pg_catalog');connected();
    if(lockKey!==null){await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1,0))',[lockKey]);connected();}
    const result=await run(client);connected();await client.query('COMMIT');connected();return result;
  }catch(error){try{await client.query('ROLLBACK');}catch{destroyed=true;}if(error instanceof LineCommentError)throw error;throw new LineCommentError('STORAGE_FAILED',operation);}
  // oxlint-disable-next-line eslint/no-unsafe-finally -- Keep driver release errors within the controlled operation context.
  finally{client.off('error',onError);try{client.release(destroyed);}catch{throw new LineCommentError('STORAGE_FAILED',operation+' release');}}
}
