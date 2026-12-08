import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {projectCommandTransaction} from './projects/project-command-transaction.js';

/** Explicit source installer only. No API/worker import, runtime grants or startup migration. */
export async function migrateAdaptationProductions(pool:Pool):Promise<void>{
  const sql=await readFile(new URL('./adaptation-production-migrations/0001-productions.sql',import.meta.url),'utf8');
  if(sql.includes('\r'))throw new ProjectApplicationError('CONFLICT','adaptation production migration bytes');
  const checksum=createHash('sha256').update(sql).digest('hex');
  await projectCommandTransaction(pool,'adaptation production installation',async client=>{
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('camery_projects:adaptation-production-migrations',0::pg_catalog.int8))");
    const ready=await client.query("SELECT pg_catalog.to_regclass('camery_projects.projects') IS NOT NULL AND pg_catalog.to_regclass('camery_bible.runs') IS NOT NULL AND pg_catalog.to_regclass('camery_outline.runs') IS NOT NULL AS ready");
    if(ready.rows.length!==1||ready.rows[0]?.ready!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','adaptation production prerequisites');
    await client.query('CREATE TABLE IF NOT EXISTS camery_projects.adaptation_production_migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const applied=await client.query('SELECT version,checksum FROM camery_projects.adaptation_production_migrations ORDER BY version');
    if(applied.rows.length>1||applied.rows.some(row=>row.version!==1||row.checksum!==checksum))throw new ProjectApplicationError('CONFLICT','adaptation production migration checksum');
    if(!applied.rows.length){await client.query(sql);await client.query('INSERT INTO camery_projects.adaptation_production_migrations(version,checksum) VALUES($1,$2)',[1,checksum]);}
    await client.query('REVOKE ALL ON camery_projects.adaptation_production_migrations FROM PUBLIC');
  });
}
