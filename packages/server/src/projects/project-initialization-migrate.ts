import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {projectCommandTransaction} from './project-command-transaction.js';
import {ProjectApplicationError} from './intent-contracts.js';

/** Separate explicit installer migration; original identity/versioning migration histories stay unchanged. */
export async function migrateProjectInitializations(pool:Pool):Promise<void>{
  const sql=await readFile(new URL('./project-initialization-migrations/0001-project-initializations.sql',import.meta.url),'utf8'),checksum=createHash('sha256').update(sql,'utf8').digest('hex');
  await projectCommandTransaction(pool,'project initialization migration',async client=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('camery_projects:project-initialization-migrations',0))");
    await client.query('CREATE TABLE IF NOT EXISTS camery_projects.project_initialization_migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const stored=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_projects.project_initialization_migrations ORDER BY version');
    if(stored.rows.length>1||stored.rows.length===1&&(stored.rows[0]!.version!==1||stored.rows[0]!.checksum!==checksum))throw new ProjectApplicationError('CONFLICT','project initialization migration checksum');
    if(stored.rows.length===0){await client.query(sql);await client.query('INSERT INTO camery_projects.project_initialization_migrations(version,checksum) VALUES(1,$1)',[checksum]);}
  });
}
