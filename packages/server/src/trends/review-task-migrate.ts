import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {TrendsError} from './contracts.js';
import {trendTransaction} from './transaction.js';

/** Explicit installer only. Workers and API entry points never invoke this function. */
export async function migrateTrendReviewTasks(pool:Pool):Promise<void>{
  let sql:string;try{sql=await readFile(new URL('./review-task-migrations/0001-review-tasks.sql',import.meta.url),'utf8');}catch{throw new TrendsError('STORAGE_FAILED','read trend task migration');}
  if(sql.includes('\r'))throw new TrendsError('STORAGE_FAILED','trend task migration line endings');const checksum=createHash('sha256').update(sql).digest('hex');
  await trendTransaction(pool,'install trend review task registry',false,'camery-trend-review-task-schema/v1',async client=>{
    const ready=await client.query<{present:boolean}>("SELECT pg_catalog.to_regclass('camery_trends.review_reports') IS NOT NULL AS present");if(ready.rows[0]?.present!==true)throw new TrendsError('STORAGE_FAILED','trend review archive prerequisite');
    await client.query('CREATE TABLE IF NOT EXISTS camery_trends.review_task_migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const applied=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_trends.review_task_migrations ORDER BY version');
    if(applied.rows.length){if(applied.rows.length!==1||applied.rows[0]!.version!==1||applied.rows[0]!.checksum!==checksum)throw new TrendsError('STORAGE_FAILED','trend task migration checksum');return;}
    await client.query(sql);await client.query('INSERT INTO camery_trends.review_task_migrations(version,checksum) VALUES(1,$1)',[checksum]);
    await client.query('REVOKE ALL ON camery_trends.review_task_migrations FROM PUBLIC');
  });
}
