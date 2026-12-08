import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {projectCommandTransaction} from './projects/project-command-transaction.js';

/** Explicit installer only. Worker startup neither migrates nor grants runtime access. */
export async function migrateScreenplayProductions(pool:Pool):Promise<void>{
  const sql=await readFile(new URL('./screenplay-production-migrations/0001-productions.sql',import.meta.url),'utf8');
  if(sql.includes('\r'))throw new ProjectApplicationError('CONFLICT','screenplay production migration bytes');
  const checksum=createHash('sha256').update(sql).digest('hex');
  await projectCommandTransaction(pool,'screenplay production installation',async client=>{
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('camery_projects:screenplay-production-migrations',0::pg_catalog.int8))");
    const ready=await client.query("SELECT pg_catalog.to_regclass('camery_projects.projects') IS NOT NULL AND pg_catalog.to_regclass('camery_screenplay.generation_runs') IS NOT NULL AND pg_catalog.to_regclass('camery_screenplay.native_bindings') IS NOT NULL AS ready");
    if(ready.rows.length!==1||ready.rows[0]?.ready!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','screenplay production prerequisites');
    await client.query('CREATE TABLE IF NOT EXISTS camery_projects.screenplay_production_migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const applied=await client.query('SELECT version,checksum FROM camery_projects.screenplay_production_migrations ORDER BY version');
    if(applied.rows.length>1||applied.rows.some(row=>row.version!==1||row.checksum!==checksum))throw new ProjectApplicationError('CONFLICT','screenplay production migration checksum');
    if(!applied.rows.length){await client.query(sql);await client.query('INSERT INTO camery_projects.screenplay_production_migrations(version,checksum) VALUES($1,$2)',[1,checksum]);}
    await client.query('REVOKE ALL ON camery_projects.screenplay_production_migrations FROM PUBLIC');
  });
}
