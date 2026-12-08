import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

/** Explicit installation only; not registered in API or worker startup. Never grants or changes deployed roles. */
export async function migrateAppearanceRecognition(pool:Pool):Promise<void>{
  const migrations=await Promise.all(['0001-recognition-runs.sql','0002-recognition-results.sql','0003-recognition-reviews.sql'].map(async(name,index)=>{const sql=await readFile(new URL('./appearance-migrations/'+name,import.meta.url),'utf8');return {version:index+1,sql,checksum:createHash('sha256').update(sql,'utf8').digest('hex')};}));
  await projectCommandTransaction(pool,'appearance recognition explicit migration',async client=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('camery_projects:migrations',0))");await client.query("SELECT pg_advisory_xact_lock(hashtextextended('camery_appearance:migrations',0))");
    const result=await client.query<{installed:boolean}>("SELECT to_regclass('camery_projects.projects') IS NOT NULL AND to_regclass('camery_projects.principals') IS NOT NULL AND to_regclass('camery_versioning.projects') IS NOT NULL AND to_regclass('camery_versioning.snapshots') IS NOT NULL AND to_regclass('camery_durable.tasks') IS NOT NULL AND to_regclass('camery_durable.steps') IS NOT NULL AND to_regclass('camery_durable.events') IS NOT NULL AND to_regclass('camery_agents.budget_projects') IS NOT NULL AND to_regclass('camery_agents.budget_allocations') IS NOT NULL AND to_regclass('camery_agents.budget_events') IS NOT NULL AS installed");
    if(result.rows.length!==1||result.rows[0]!.installed!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','appearance recognition project, durable and shared budget prerequisites');
    await client.query('CREATE SCHEMA IF NOT EXISTS camery_appearance');await client.query('CREATE TABLE IF NOT EXISTS camery_appearance.migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const prior=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_appearance.migrations ORDER BY version');if(prior.rows.length>migrations.length||prior.rows.some((row,index)=>row.version!==migrations[index]!.version||row.checksum!==migrations[index]!.checksum))throw new ProjectApplicationError('CONFLICT','appearance recognition migration checksum');
    for(const migration of migrations.slice(prior.rows.length)){await client.query(migration.sql);await client.query('INSERT INTO camery_appearance.migrations(version,checksum) VALUES($1,$2)',[migration.version,migration.checksum]);}
  });
}
