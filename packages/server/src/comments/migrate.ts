import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {LineCommentError} from './contracts.js';
import {commentTransaction} from './transaction.js';

/** Explicit installer only; runtime applications neither migrate nor change privileges. */
export async function migrateLineComments(pool:Pool):Promise<void>{
  let sql:string;try{sql=await readFile(new URL('./migrations/0001-line-comments.sql',import.meta.url),'utf8');}catch{throw new LineCommentError('STORAGE_FAILED','read migration');}
  if(sql.includes('\r'))throw new LineCommentError('STORAGE_FAILED','migration line endings');const checksum=createHash('sha256').update(sql).digest('hex');
  await commentTransaction(pool,'install line comments',false,'camery-line-comments-schema/v1',async client=>{
    await client.query('CREATE SCHEMA IF NOT EXISTS camery_comments');await client.query('CREATE TABLE IF NOT EXISTS camery_comments.migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const applied=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_comments.migrations ORDER BY version');
    if(applied.rows.length){if(applied.rows.length!==1||applied.rows[0]!.version!==1||applied.rows[0]!.checksum!==checksum)throw new LineCommentError('STORAGE_FAILED','migration checksum');return;}
    await client.query(sql);await client.query('INSERT INTO camery_comments.migrations(version,checksum) VALUES(1,$1)',[checksum]);
  });
}
