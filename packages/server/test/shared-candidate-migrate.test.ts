import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {expect,it,vi} from 'vitest';
import {migrateSharedCandidateCatalog} from '../src/projects/shared-candidate-migrate.js';

async function fixture(){
  const groups={projects:['migrations/0001-identity-bindings.sql','migrations/0002-application-intents.sql','migrations/0003-candidate-catalog.sql'],outline:['outline-intent-migrations/0001-outline-intents.sql','outline-intent-migrations/0002-outline-candidate-catalog.sql'],screenplay:['screenplay-intent-migrations/0001-screenplay-intents.sql'],shared:['shared-candidate-migrations/0001-shared-candidate-catalog.sql']};
  const checks=async(paths:string[])=>Promise.all(paths.map(async(path,index)=>({version:index+1,checksum:createHash('sha256').update(await readFile(new URL('../src/projects/'+path,import.meta.url))).digest('hex')})));
  const state={ready:true,projects:await checks(groups.projects),outline:await checks(groups.outline),screenplay:await checks(groups.screenplay),shared:[] as {version:number;checksum:string}[],fail:'',disconnect:false};
  const extension=(await checks(groups.shared))[0]!,events=new EventEmitter();let previous=structuredClone(state.shared);
  const query=vi.fn(async(sql:string,values:unknown[]=[])=>{if(state.fail&&sql.includes(state.fail))throw new Error('private installer credential');if(sql.startsWith('BEGIN'))previous=structuredClone(state.shared);if(sql==='ROLLBACK')state.shared=previous;if(state.disconnect&&sql==='COMMIT')events.emit('error',new Error('private connection'));
    if(sql.includes('to_regclass'))return {rows:[{ready:state.ready}]};
    for(const [table,rows] of [['migrations',state.projects],['outline_migrations',state.outline],['screenplay_migrations',state.screenplay],['shared_candidate_migrations',state.shared]] as const)if(sql===`SELECT version,checksum FROM camery_projects.${table} ORDER BY version`)return {rows};
    if(sql.startsWith('INSERT INTO camery_projects.shared_candidate_migrations'))state.shared.push({version:values[0] as number,checksum:values[1] as string});return {rows:[]};
  });const release=vi.fn(),client=Object.assign(events,{query,release}),pool={connect:vi.fn(async()=>client)} as unknown as Pool;
  return {state,extension,query,release,pool};
}
it('installs only the header view once after verifying every actual prerequisite checksum',async()=>{const f=await fixture();await migrateSharedCandidateCatalog(f.pool);await migrateSharedCandidateCatalog(f.pool);expect(f.state.shared).toEqual([f.extension]);const sql=f.query.mock.calls.map(([text])=>text);expect(sql.filter(text=>text.includes('CREATE VIEW camery_projects.shared_candidate_headers'))).toHaveLength(1);expect(sql).toContain('SET LOCAL search_path = pg_catalog');expect(sql.some(text=>text.startsWith('GRANT'))).toBe(false);});
it.each(['projects','outline','screenplay'] as const)('rejects missing or changed %s prerequisites without creating the view',async kind=>{const f=await fixture();f.state[kind][0]!.checksum='0'.repeat(64);await expect(migrateSharedCandidateCatalog(f.pool)).rejects.toMatchObject({code:'CONFLICT'});expect(f.query.mock.calls.some(([sql])=>sql.includes('CREATE VIEW'))).toBe(false);f.state[kind]=[];await expect(migrateSharedCandidateCatalog(f.pool)).rejects.toMatchObject({code:'SCHEMA_UPGRADE_REQUIRED'});});
it('rejects unknown shared migrations and absent prerequisite schemas',async()=>{const f=await fixture();f.state.shared=[{version:2,checksum:f.extension.checksum}];await expect(migrateSharedCandidateCatalog(f.pool)).rejects.toMatchObject({code:'CONFLICT'});f.state.ready=false;await expect(migrateSharedCandidateCatalog(f.pool)).rejects.toMatchObject({code:'SCHEMA_UPGRADE_REQUIRED'});});
it('rolls back failed view installation and hides driver diagnostics',async()=>{const f=await fixture();f.state.fail='CREATE VIEW';const error:unknown=await migrateSharedCandidateCatalog(f.pool).catch(value=>value as unknown);expect(error).toMatchObject({code:'STORAGE_FAILED'});expect(String(error)).not.toContain('private');expect(f.state.shared).toEqual([]);expect(f.query.mock.calls.at(-1)).toEqual(['ROLLBACK']);expect(f.release).toHaveBeenCalledOnce();});
