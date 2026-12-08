import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {generationTransaction,GenerationError} from './generation-data.js';

/** Explicit installation only; API, relay, adapters and module imports never execute DDL or GRANT. */
export async function migrateGenerationLedger(pool:Pool){
  const migrations=await Promise.all(['0001-generation-ledger.sql','0002-generation-progress.sql','0003-generation-inputs.sql','0004-generation-resources.sql','0005-generation-media.sql','0006-generation-recovery.sql','0007-generation-cancellation.sql','0008-generation-candidate-review.sql','0009-generation-shot-source.sql'].map(async(name,index)=>{const sql=await readFile(new URL('./migrations/'+name,import.meta.url),'utf8');return {version:index+1,sql,checksum:createHash('sha256').update(sql,'utf8').digest('hex')};}));
  return generationTransaction(pool,'camery_integrations:migrations',async client=>{await client.query('CREATE SCHEMA IF NOT EXISTS camery_integrations');await client.query('CREATE TABLE IF NOT EXISTS camery_integrations.migrations(version integer PRIMARY KEY,checksum text NOT NULL)');const old=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_integrations.migrations ORDER BY version');if(old.rows.length>migrations.length||old.rows.some((row,index)=>row.version!==index+1||row.checksum!==migrations[index]?.checksum))throw new GenerationError('CONFLICT','generation migration checksum');for(const migration of migrations.slice(old.rows.length)){await client.query(migration.sql);await client.query('INSERT INTO camery_integrations.migrations(version,checksum) VALUES($1,$2)',[migration.version,migration.checksum]);}});
}
