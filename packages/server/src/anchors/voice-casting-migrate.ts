import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

/** Explicit installer only; never called from an API request, runtime constructor or worker. */
export async function migrateVoiceCasting(pool:Pool):Promise<void>{
  const migrations=await Promise.all(['0001-voice-preparations.sql','0002-voice-launches.sql','0003-voice-provider-permits.sql','0004-voice-media-archives.sql'].map(async(name,index)=>{
    try{const sql=await readFile(new URL('./voice-migrations/'+name,import.meta.url),'utf8');return {version:index+1,sql,checksum:createHash('sha256').update(sql,'utf8').digest('hex')};}
    catch{throw new ProjectApplicationError('STORAGE_FAILED','voice casting migration source');}
  }));
  await projectCommandTransaction(pool,'voice explicit migration',async client=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('camery_projects:migrations',0))");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('camery_voice_casting:migrations',0))");
    const prerequisites=await client.query<{installed:boolean}>("SELECT to_regclass('camery_projects.projects') IS NOT NULL AND to_regclass('camery_projects.principals') IS NOT NULL AND to_regclass('camery_versioning.projects') IS NOT NULL AND to_regclass('camery_versioning.snapshots') IS NOT NULL AS installed");
    if(prerequisites.rows.length!==1||prerequisites.rows[0]!.installed!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','voice casting prerequisite installation');
    await client.query('CREATE SCHEMA IF NOT EXISTS camery_voice_casting');
    await client.query('CREATE TABLE IF NOT EXISTS camery_voice_casting.migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const previous=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_voice_casting.migrations ORDER BY version');
    if(previous.rows.length>migrations.length||previous.rows.some((row,index)=>row.version!==migrations[index]!.version||row.checksum!==migrations[index]!.checksum))throw new ProjectApplicationError('CONFLICT','voice migration checksum prefix');
    for(const migration of migrations.slice(previous.rows.length)){
      if(migration.version===2){
        const dependencies=await client.query<{installed:boolean}>("SELECT to_regclass('camery_durable.tasks') IS NOT NULL AND to_regclass('camery_durable.steps') IS NOT NULL AND to_regclass('camery_durable.events') IS NOT NULL AND to_regclass('camery_agents.budget_projects') IS NOT NULL AND to_regclass('camery_agents.budget_allocations') IS NOT NULL AND to_regclass('camery_agents.budget_events') IS NOT NULL AS installed");
        if(dependencies.rows.length!==1||dependencies.rows[0]!.installed!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','voice durable/shared-budget prerequisite installation');
      }
      if(migration.version===3){
        const dependencies=await client.query<{installed:boolean}>("SELECT to_regclass('camery_anchor_casting.provider_connections') IS NOT NULL AND to_regclass('camery_anchor_casting.provider_permits') IS NOT NULL AS installed");
        if(dependencies.rows.length!==1||dependencies.rows[0]!.installed!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','voice shared image/voice provider namespace prerequisite installation');
      }
      await client.query(migration.sql);await client.query('INSERT INTO camery_voice_casting.migrations(version,checksum) VALUES($1,$2)',[migration.version,migration.checksum]);
    }
  });
}
