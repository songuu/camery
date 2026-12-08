import type {Pool,PoolClient} from 'pg';
import type {AnchorCastingPreparation} from '@camery/ir/anchor-casting';
import {captureProjectCommand,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {ANCHOR_CASTING_RECORD_BYTES} from './casting-contracts.js';
import {CastingRecordKeySchema,captureCastingRecord,castingRecordKey,castingRecordDigest,type CastingRecord,type CastingRecordKey} from './casting-record.js';

type Row={tenant_id:string;project_key:string;preparation_id:string;subject_id:string;ir_author_id:string;ir_tenant_id:string;ir_project_id:string;command_digest:string;record_digest:string;created_at:Date|string;record:unknown};
const columns='tenant_id,project_key,preparation_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,command_digest,record_digest,created_at,record';
const values=(key:CastingRecordKey)=>[key.tenantId,key.projectKey,key.preparationId];
function rowRecord(row:Row,key:CastingRecordKey,collision=false):Readonly<CastingRecord>{
  if(row.subject_id!==key.subjectId||row.ir_author_id!==key.authorId||row.ir_tenant_id!==key.target.tenantId||row.ir_project_id!==key.target.projectId)throw new ProjectApplicationError(collision?'CONFLICT':'NOT_FOUND','anchor casting original owner and binding');
  const record=captureCastingRecord(row.record,key),p=record.preparation;
  try{
    const createdAt=row.created_at instanceof Date?row.created_at.toISOString():row.created_at;
    if(row.tenant_id!==key.tenantId||row.project_key!==key.projectKey||row.preparation_id!==key.preparationId||row.command_digest!==p.commandDigest||row.record_digest!==record.recordDigest||createdAt!==record.createdAt)throw new Error();
    return record;
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','anchor casting stored row binding');}
}
async function selected(client:Pick<PoolClient,'query'>,key:CastingRecordKey):Promise<Row|null>{
  const result=await client.query<Row>(`SELECT ${columns} FROM camery_anchor_casting.preparations WHERE tenant_id=$1 AND project_key=$2 AND preparation_id=$3`,values(key));
  if(result.rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','anchor casting duplicate preparation');return result.rows[0]??null;
}

/** Immutable preparation authority. Runtime operations never install schemas or grant permission. */
export async function readCastingPreparationInTransaction(client:PoolClient,input:CastingRecordKey):Promise<Readonly<CastingRecord>|null>{
  const key=captureProjectCommand(CastingRecordKeySchema,input,'anchor casting transaction source key',4096),row=await selected(client,key);return row?rowRecord(row,key):null;
}
/** Locks the actual native authority only for a new save/launch; immutable replay must run before this gate. */
export async function assertCastingSource(client:PoolClient,key:CastingRecordKey,source:AnchorCastingPreparation['source']):Promise<void>{
  const bound=await client.query<{package_id:string;head_revision:string;write_version:string;package:unknown}>(
    'SELECT v.package_id,v.head_revision::text,v.write_version::text,s.package FROM camery_projects.projects p JOIN camery_versioning.projects v ON v.tenant_id=p.ir_tenant_id AND v.project_id=p.ir_project_id JOIN camery_versioning.snapshots s ON s.tenant_id=v.tenant_id AND s.project_id=v.project_id AND s.revision=v.head_revision WHERE p.tenant_id=$1 AND p.project_id=$2 AND p.ir_tenant_id=$3 AND p.ir_project_id=$4 FOR SHARE OF p,v',
    [key.tenantId,key.projectKey,key.target.tenantId,key.target.projectId]);
  if(bound.rows.length!==1)throw new ProjectApplicationError('CONFLICT','anchor casting actual project binding');
  const actual=bound.rows[0]!;
  if(actual.package_id!==source.packageId||actual.head_revision!==String(source.snapshotRevision))throw new ProjectApplicationError('SNAPSHOT_STALE','anchor casting source at save');
  if(actual.write_version!==String(source.writeVersion))throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','anchor casting source at save');
  if(castingRecordDigest(actual.package,67_108_864)!==source.packageDigest)throw new ProjectApplicationError('STORAGE_FAILED','anchor casting actual snapshot digest');
  const principal=await client.query<{ir_actor_id:string}>('SELECT ir_actor_id FROM camery_projects.principals WHERE tenant_id=$1 AND principal_kind=\'user\' AND principal_key=$2 AND ir_tenant_id=$3 FOR SHARE',[key.tenantId,key.subjectId,key.target.tenantId]);
  if(principal.rows.length!==1||principal.rows[0]!.ir_actor_id!==key.authorId)throw new ProjectApplicationError('CONFLICT','anchor casting actual author binding');
}

export class PostgresAnchorCastingStore{
  constructor(private readonly pool:Pool){}
  async find(input:CastingRecordKey):Promise<Readonly<CastingRecord>|null>{
    const key=captureProjectCommand(CastingRecordKeySchema,input,'anchor casting original key',4096);
    try{const row=await selected(this.pool,key);return row?rowRecord(row,key):null;}
    catch(error){if(error instanceof ProjectApplicationError)throw error;throw new ProjectApplicationError('STORAGE_FAILED','anchor casting original read');}
  }
  async put(input:CastingRecord):Promise<Readonly<CastingRecord>>{
    const record=captureCastingRecord(input),key=castingRecordKey(record.preparation),p=record.preparation;
    return projectCommandTransaction(this.pool,'anchor casting preparation save',async client=>{
      // Serialize preparation identities in this business project; no model/file I/O occurs while holding the lock.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['camery_anchor_casting:'+castingRecordDigest({tenantId:key.tenantId,projectKey:key.projectKey})]);
      const prior=await selected(client,key);
      if(prior){const original=rowRecord(prior,key,true);if(original.preparation.commandDigest!==p.commandDigest)throw new ProjectApplicationError('CONFLICT','anchor casting original command changed');return original;}
      await assertCastingSource(client,key,p.source);
      await client.query('INSERT INTO camery_anchor_casting.preparations(tenant_id,project_key,preparation_id,subject_id,principal_kind,ir_author_id,ir_tenant_id,ir_project_id,command_digest,record_digest,created_at,record) VALUES($1,$2,$3,$4,\'user\',$5,$6,$7,$8,$9,$10,$11::jsonb)',
        [...values(key),key.subjectId,key.authorId,key.target.tenantId,key.target.projectId,p.commandDigest,record.recordDigest,record.createdAt,projectCommandJson(record,ANCHOR_CASTING_RECORD_BYTES,'anchor casting stored record')]);
      await client.query('INSERT INTO camery_anchor_casting.identities(tenant_id,project_key,identity_id,preparation_id,role,candidate_index) VALUES($1,$2,$3,$3,\'preparation\',NULL)',values(key));
      for(const candidate of p.candidates)await client.query('INSERT INTO camery_anchor_casting.identities(tenant_id,project_key,identity_id,preparation_id,role,candidate_index) VALUES($1,$2,$3,$4,\'candidate\',$5)',[key.tenantId,key.projectKey,candidate.id,key.preparationId,candidate.index]);
      const saved=await selected(client,key);if(!saved)throw new ProjectApplicationError('STORAGE_FAILED','anchor casting saved record missing');
      const actual=rowRecord(saved,key);if(actual.recordDigest!==record.recordDigest)throw new ProjectApplicationError('STORAGE_FAILED','anchor casting actual saved record');return actual;
    });
  }
}
