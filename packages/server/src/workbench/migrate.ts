import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {WorkbenchDraftError} from './draft-data.js';
import {draftTransaction} from './draft-transaction.js';
import migrationFiles from './migration-files.json' with {type:'json'};

/** Explicit installer entry only. The API does not import this module or create tables during requests. */
export async function migrateWorkbenchDrafts(pool:Pool):Promise<void>{
  const migrations:Array<{sql:string;checksum:string}>=[];
  if(migrationFiles.length===0||migrationFiles.length>9999||migrationFiles.some((name,index)=>!new RegExp('^'+String(index+1).padStart(4,'0')+'-[a-z0-9-]+\\.sql$(?![\\s\\S])').test(name)))throw new WorkbenchDraftError('STORAGE_FAILED','author draft migration manifest');
  for(const file of migrationFiles){let sql:string;try{sql=await readFile(new URL('./migrations/'+file,import.meta.url),'utf8');}catch{throw new WorkbenchDraftError('STORAGE_FAILED','read author draft migration');}if(sql.includes('\r'))throw new WorkbenchDraftError('STORAGE_FAILED','author draft migration line endings');migrations.push({sql,checksum:createHash('sha256').update(sql).digest('hex')});}
  await draftTransaction(pool,'camery-workbench-author-drafts-schema/v1',async client=>{
    await client.query('CREATE SCHEMA IF NOT EXISTS camery_workbench');await client.query('CREATE TABLE IF NOT EXISTS camery_workbench.migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const applied=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_workbench.migrations ORDER BY version');
    if(applied.rows.length>migrations.length||applied.rows.some((row,index)=>row.version!==index+1||row.checksum!==migrations[index]?.checksum))throw new WorkbenchDraftError('STORAGE_FAILED','author draft migration checksum');
    for(let index=applied.rows.length;index<migrations.length;index++){const migration=migrations[index]!;await client.query(migration.sql);await client.query('INSERT INTO camery_workbench.migrations(version,checksum) VALUES($1,$2)',[index+1,migration.checksum]);}
  });
}
