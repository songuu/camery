import type {Pool,PoolClient} from 'pg';
import {intakeTransaction} from '../intake/transaction.js';
import {TrendsError} from './contracts.js';

export async function trendTransaction<T>(pool:Pool,operation:string,readOnly:boolean,lockKey:string|null,run:(client:PoolClient)=>Promise<T>):Promise<T>{
  // The intake helper intentionally controls foreign callback errors; retain only our own typed error outside that boundary.
  let businessError:TrendsError|undefined;
  try{return await intakeTransaction(pool,operation,readOnly,lockKey,async client=>{try{return await run(client);}catch(error){if(error instanceof TrendsError)businessError=error;throw error;}});}
  catch{if(businessError)throw businessError;throw new TrendsError('STORAGE_FAILED',operation);}
}
