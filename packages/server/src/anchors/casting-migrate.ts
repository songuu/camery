import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

/** Explicit source installer, after versioning and project identity installation. Never called by a runtime request. */
export async function migrateAnchorCasting(pool:Pool):Promise<void>{
  const migrations=await Promise.all(['0001-casting-preparations.sql','0002-casting-launches.sql','0003-casting-provider-permits.sql','0004-casting-media-archives.sql'].map(async(name,index)=>{
    try{const sql=await readFile(new URL('./migrations/'+name,import.meta.url),'utf8');return {version:index+1,sql,checksum:createHash('sha256').update(sql,'utf8').digest('hex')};}
    catch{throw new ProjectApplicationError('STORAGE_FAILED','anchor casting migration source');}
  }));
  await projectCommandTransaction(pool,'anchor casting explicit migration',async client=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('camery_projects:migrations',0))");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('camery_anchor_casting:migrations',0))");
    const prerequisites=await client.query<{projects:boolean;principals:boolean;versions:boolean;snapshots:boolean}>("SELECT to_regclass('camery_projects.projects') IS NOT NULL AS projects,to_regclass('camery_projects.principals') IS NOT NULL AS principals,to_regclass('camery_versioning.projects') IS NOT NULL AS versions,to_regclass('camery_versioning.snapshots') IS NOT NULL AS snapshots");
    const row=prerequisites.rows[0];if(prerequisites.rows.length!==1||!row||row.projects!==true||row.principals!==true||row.versions!==true||row.snapshots!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','anchor casting prerequisite installation');
    await client.query('CREATE SCHEMA IF NOT EXISTS camery_anchor_casting');
    await client.query('CREATE TABLE IF NOT EXISTS camery_anchor_casting.migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const prior=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_anchor_casting.migrations ORDER BY version');
    if(prior.rows.length>migrations.length||prior.rows.some((row,index)=>row.version!==migrations[index]!.version||row.checksum!==migrations[index]!.checksum))throw new ProjectApplicationError('CONFLICT','anchor casting migration checksum');
    for(const migration of migrations.slice(prior.rows.length)){
      if(migration.version===2){
        const dependencies=await client.query<{installed:boolean}>("SELECT to_regclass('camery_durable.tasks') IS NOT NULL AND to_regclass('camery_durable.steps') IS NOT NULL AND to_regclass('camery_durable.events') IS NOT NULL AND to_regclass('camery_agents.budget_projects') IS NOT NULL AND to_regclass('camery_agents.budget_allocations') IS NOT NULL AND to_regclass('camery_agents.budget_events') IS NOT NULL AS installed");
        if(dependencies.rows.length!==1||dependencies.rows[0]!.installed!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','anchor casting durable/shared-budget installation');
      }
      await client.query(migration.sql);await client.query('INSERT INTO camery_anchor_casting.migrations(version,checksum) VALUES($1,$2)',[migration.version,migration.checksum]);
    }
  });
}
