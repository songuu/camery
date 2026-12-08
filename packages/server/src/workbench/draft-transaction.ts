import type {Pool,PoolClient} from 'pg';
import {WorkbenchDraftError} from './draft-data.js';

export async function draftTransaction<T>(pool:Pool,lock:string,run:(client:PoolClient)=>Promise<T>):Promise<T>{
  let client:PoolClient;try{client=await pool.connect();}catch{throw new WorkbenchDraftError('STORAGE_FAILED','draft transaction connection');}
  let destroyed=false;const onError=()=>{destroyed=true;},connected=()=>{if(destroyed)throw new WorkbenchDraftError('STORAGE_FAILED','draft transaction connection');};client.on('error',onError);
  try{
    await client.query('BEGIN');connected();await client.query('SET LOCAL search_path=pg_catalog');connected();await client.query("SET LOCAL lock_timeout='5s'");await client.query("SET LOCAL statement_timeout='30s'");connected();
    await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1,0))',[lock]);connected();
    const result=await run(client);connected();await client.query('COMMIT');connected();return result;
  }catch(problem){try{await client.query('ROLLBACK');}catch{destroyed=true;}if(problem instanceof WorkbenchDraftError)throw problem;throw new WorkbenchDraftError('STORAGE_FAILED','draft transaction');}
  // oxlint-disable-next-line eslint/no-unsafe-finally -- Connection release failures must remain redacted as STORAGE_FAILED.
  finally{client.off('error',onError);try{client.release(destroyed);}catch{throw new WorkbenchDraftError('STORAGE_FAILED','draft transaction release');}}
}
