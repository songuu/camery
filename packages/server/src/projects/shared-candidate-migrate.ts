import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {ProjectApplicationError} from './intent-contracts.js';
import {projectCommandTransaction} from './project-command-transaction.js';

type Migration={version:number;sql:string;checksum:string};
async function migration(path:string,version:number):Promise<Migration>{
  const sql=await readFile(new URL(path,import.meta.url),'utf8');if(sql.includes('\r'))throw new ProjectApplicationError('CONFLICT','shared candidate migration bytes');
  return {version,sql,checksum:createHash('sha256').update(sql).digest('hex')};
}
function required(rows:{version:number;checksum:string}[],expected:Migration[]){
  if(rows.length<expected.length)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','shared candidate prerequisites');
  if(rows.length!==expected.length||rows.some((row,index)=>row.version!==expected[index]?.version||row.checksum!==expected[index]?.checksum))throw new ProjectApplicationError('CONFLICT','shared candidate prerequisite checksum');
}
/** Explicit installer only; view owners retain body authority and the independent reader receives no base-table grants. */
export async function migrateSharedCandidateCatalog(pool:Pool):Promise<void>{
  await projectCommandTransaction(pool,'shared candidate migration',async client=>{
    const project=await Promise.all(['0001-identity-bindings.sql','0002-application-intents.sql','0003-candidate-catalog.sql'].map((name,index)=>migration('./migrations/'+name,index+1)));
    const outline=await Promise.all(['0001-outline-intents.sql','0002-outline-candidate-catalog.sql'].map((name,index)=>migration('./outline-intent-migrations/'+name,index+1)));
    const screenplay=[await migration('./screenplay-intent-migrations/0001-screenplay-intents.sql',1)],extension=await migration('./shared-candidate-migrations/0001-shared-candidate-catalog.sql',1);
    // Existing installers all acquire projects last. Shared installation takes no upstream locks after projects.
    for(const name of ['camery_script:migrations','camery_outline:migrations','camery_screenplay:migrations','camery_projects:migrations'])await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1,0))',[name]);
    const schemas=await client.query<{ready:boolean}>("SELECT pg_catalog.to_regclass('camery_projects.migrations') IS NOT NULL AND pg_catalog.to_regclass('camery_projects.outline_migrations') IS NOT NULL AND pg_catalog.to_regclass('camery_projects.screenplay_migrations') IS NOT NULL AND pg_catalog.to_regclass('camery_screenplay.generation_runs') IS NOT NULL AS ready");
    if(schemas.rows.length!==1||schemas.rows[0]?.ready!==true)throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','shared candidate prerequisite schemas');
    for(const [table,expected] of [['migrations',project],['outline_migrations',outline],['screenplay_migrations',screenplay]] as const)required((await client.query(`SELECT version,checksum FROM camery_projects.${table} ORDER BY version`)).rows,expected);
    await client.query('CREATE TABLE IF NOT EXISTS camery_projects.shared_candidate_migrations(version integer PRIMARY KEY,checksum text NOT NULL)');
    const installed=await client.query<{version:number;checksum:string}>('SELECT version,checksum FROM camery_projects.shared_candidate_migrations ORDER BY version');
    if(installed.rows.length>1||installed.rows.some(row=>row.version!==1||row.checksum!==extension.checksum))throw new ProjectApplicationError('CONFLICT','shared candidate migration checksum');
    if(!installed.rows.length){await client.query(extension.sql);await client.query('INSERT INTO camery_projects.shared_candidate_migrations(version,checksum) VALUES($1,$2)',[1,extension.checksum]);}
  });
}
