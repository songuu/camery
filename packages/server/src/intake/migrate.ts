import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {IntakeError} from './contracts.js';
import {intakeTransaction} from './transaction.js';

/** Explicit installer only. Public adapters never install tables or grant runtime privileges. */
export async function migrateTrendIntake(pool:Pool):Promise<void>{
  const sql=await readFile(new URL('./migrations/0001-trend-intake.sql',import.meta.url),'utf8');if(sql.includes('\r'))throw new IntakeError('STORAGE_FAILED','migration line endings');const checksum=createHash('sha256').update(sql).digest('hex');
  await intakeTransaction(pool,'install trend intake',false,'camery-trend-intake-schema/v1',async client=>{
    await client.query('CREATE SCHEMA IF NOT EXISTS camery_intake');
    await client.query('CREATE TABLE IF NOT EXISTS camery_intake.migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const applied=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_intake.migrations ORDER BY version');
    if(applied.rows.length){if(applied.rows.length!==1||applied.rows[0]!.version!==1||applied.rows[0]!.checksum!==checksum)throw new IntakeError('STORAGE_FAILED','migration checksum');return;}
    await client.query(sql);await client.query('INSERT INTO camery_intake.migrations(version,checksum) VALUES(1,$1)',[checksum]);
  });
}
