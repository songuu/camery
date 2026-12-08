import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {TrendsError} from './contracts.js';
import {trendTransaction} from './transaction.js';

/** Explicitly install after migrateTrendIntake. No runtime grants or startup migrations. */
export async function migrateTrendDigests(pool:Pool):Promise<void>{
  const files=['0001-daily-digests.sql','0002-configuration-catalog.sql'];
  const migrations=await Promise.all(files.map(async(file,index)=>{let sql:string;try{sql=await readFile(new URL('./migrations/'+file,import.meta.url),'utf8');}catch{throw new TrendsError('STORAGE_FAILED','read digest migration');}if(sql.includes('\r'))throw new TrendsError('STORAGE_FAILED','digest migration line endings');return {version:index+1,sql,checksum:createHash('sha256').update(sql).digest('hex')};}));
  await trendTransaction(pool,'install daily digests',false,'camery-trends-digest-schema/v1',async client=>{
    const installed=await client.query<{present:boolean}>("SELECT pg_catalog.to_regclass('camery_trends.signals') IS NOT NULL AS present");
    if(!installed.rows[0]?.present)throw new TrendsError('STORAGE_FAILED','intake schema required');
    await client.query('CREATE TABLE IF NOT EXISTS camery_trends.digest_migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const applied=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_trends.digest_migrations ORDER BY version');
    if(applied.rows.length>migrations.length||applied.rows.some((row,index)=>row.version!==migrations[index]!.version||row.checksum!==migrations[index]!.checksum))throw new TrendsError('STORAGE_FAILED','digest migration checksum');
    for(const migration of migrations.slice(applied.rows.length)){await client.query(migration.sql);await client.query('INSERT INTO camery_trends.digest_migrations(version,checksum) VALUES($1,$2)',[migration.version,migration.checksum]);}
  });
}
