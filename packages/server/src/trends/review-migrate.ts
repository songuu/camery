import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {TrendsError} from './contracts.js';
import {trendTransaction} from './transaction.js';

/** Explicit installer after intake; no runtime role or startup mutation. */
export async function migrateTrendReviews(pool:Pool):Promise<void>{
  let sql:string;try{sql=await readFile(new URL('./review-migrations/0001-review-reports.sql',import.meta.url),'utf8');}catch{throw new TrendsError('STORAGE_FAILED','read review migration');}
  if(sql.includes('\r'))throw new TrendsError('STORAGE_FAILED','review migration line endings');const checksum=createHash('sha256').update(sql).digest('hex');
  await trendTransaction(pool,'install trend reviews',false,'camery-trend-review-schema/v1',async client=>{
    const schema=await client.query<{present:boolean}>("SELECT pg_catalog.to_regnamespace('camery_trends') IS NOT NULL AS present");if(!schema.rows[0]?.present)throw new TrendsError('STORAGE_FAILED','intake schema required');
    await client.query('CREATE TABLE IF NOT EXISTS camery_trends.review_migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const applied=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_trends.review_migrations ORDER BY version');
    if(applied.rows.length){if(applied.rows.length!==1||applied.rows[0]!.version!==1||applied.rows[0]!.checksum!==checksum)throw new TrendsError('STORAGE_FAILED','review migration checksum');return;}
    await client.query(sql);await client.query('INSERT INTO camery_trends.review_migrations(version,checksum) VALUES(1,$1)',[checksum]);
  });
}
