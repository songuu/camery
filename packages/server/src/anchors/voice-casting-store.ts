import type {Pool,PoolClient} from 'pg';
import type {VoiceCastingPreparation} from '@camery/ir/voice-casting';
import {captureProjectCommand,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VOICE_CASTING_RECORD_BYTES} from './voice-casting-contracts.js';
import {VoiceCastingRecordKeySchema,captureVoiceCastingRecord,voiceCastingRecordKey,voiceCastingRecordDigest,type VoiceCastingRecord,type VoiceCastingRecordKey} from './voice-casting-record.js';

type Row={tenant_id:string;project_key:string;preparation_id:string;subject_id:string;ir_author_id:string;ir_tenant_id:string;ir_project_id:string;command_digest:string;record_digest:string;created_at:Date|string;record:unknown};
const columns='tenant_id,project_key,preparation_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,command_digest,record_digest,created_at,record';
const values=(key:VoiceCastingRecordKey)=>[key.tenantId,key.projectKey,key.preparationId];
function decode(row:Row,key:VoiceCastingRecordKey,collision=false):Readonly<VoiceCastingRecord>{
  if(row.subject_id!==key.subjectId||row.ir_author_id!==key.authorId||row.ir_tenant_id!==key.target.tenantId||row.ir_project_id!==key.target.projectId)throw new ProjectApplicationError(collision?'CONFLICT':'NOT_FOUND','voice original owner/native binding');
  const record=captureVoiceCastingRecord(row.record,key),createdAt=row.created_at instanceof Date?row.created_at.toISOString():row.created_at;
  if(row.tenant_id!==key.tenantId||row.project_key!==key.projectKey||row.preparation_id!==key.preparationId||row.command_digest!==record.preparation.commandDigest||row.record_digest!==record.recordDigest||createdAt!==record.createdAt)throw new ProjectApplicationError('STORAGE_FAILED','voice original stored columns');return record;
}
async function selected(client:Pick<PoolClient,'query'>,key:VoiceCastingRecordKey):Promise<Row|null>{
  const result=await client.query<Row>(`SELECT ${columns} FROM camery_voice_casting.preparations WHERE tenant_id=$1 AND project_key=$2 AND preparation_id=$3`,values(key));
  if(result.rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','duplicate voice preparation');return result.rows[0]??null;
}
export async function readVoiceCastingPreparationInTransaction(client:PoolClient,input:VoiceCastingRecordKey):Promise<Readonly<VoiceCastingRecord>|null>{
  const key=captureProjectCommand(VoiceCastingRecordKeySchema,input,'voice transaction source key',4096),row=await selected(client,key);return row?decode(row,key):null;
}

/** Fresh source gate for a new save/launch only. Immutable replay must be returned before these locks. */
export async function assertVoiceCastingSource(client:PoolClient,key:VoiceCastingRecordKey,plan:VoiceCastingPreparation):Promise<void>{
  const source=plan.source,context=plan.context.source;
  const bound=await client.query<{package_id:string;head_revision:string;write_version:string;package:unknown}>(
    'SELECT v.package_id,v.head_revision::text,v.write_version::text,s.package FROM camery_projects.projects p JOIN camery_versioning.projects v ON v.tenant_id=p.ir_tenant_id AND v.project_id=p.ir_project_id JOIN camery_versioning.snapshots s ON s.tenant_id=v.tenant_id AND s.project_id=v.project_id AND s.revision=v.head_revision WHERE p.tenant_id=$1 AND p.project_id=$2 AND p.ir_tenant_id=$3 AND p.ir_project_id=$4 FOR SHARE OF p,v',
    [key.tenantId,key.projectKey,key.target.tenantId,key.target.projectId]);
  if(bound.rows.length!==1)throw new ProjectApplicationError('CONFLICT','voice actual project binding');
  const actual=bound.rows[0]!;
  if(actual.package_id!==source.packageId||actual.head_revision!==String(context.snapshotRevision))throw new ProjectApplicationError('SNAPSHOT_STALE','voice source at new save/launch');
  if(actual.write_version!==String(context.writeVersion))throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','voice source at new save/launch');
  if(voiceCastingRecordDigest(actual.package,67_108_864)!==source.packageDigest)throw new ProjectApplicationError('STORAGE_FAILED','voice actual snapshot digest');
  const principal=await client.query<{ir_actor_id:string}>('SELECT ir_actor_id FROM camery_projects.principals WHERE tenant_id=$1 AND principal_kind=\'user\' AND principal_key=$2 AND ir_tenant_id=$3 FOR SHARE',[key.tenantId,key.subjectId,key.target.tenantId]);
  if(principal.rows.length!==1||principal.rows[0]!.ir_actor_id!==key.authorId)throw new ProjectApplicationError('CONFLICT','voice actual native author binding');
}

/** Fixed-tenant append-only authority. Construction never connects, installs schemas or grants a role. */
export class PostgresVoiceCastingStore{
  private readonly tenantId:string;
  constructor(private readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(VoiceCastingRecordKeySchema.shape.tenantId,tenantId,'voice store installed tenant',1024);}
  private key(input:VoiceCastingRecordKey){const key=captureProjectCommand(VoiceCastingRecordKeySchema,input,'voice original key',4096);if(key.tenantId!==this.tenantId)throw new ProjectApplicationError('NOT_FOUND','voice installed tenant');return key;}
  async find(input:VoiceCastingRecordKey):Promise<Readonly<VoiceCastingRecord>|null>{
    const key=this.key(input);try{const row=await selected(this.pool,key);return row?decode(row,key):null;}catch(problem){if(problem instanceof ProjectApplicationError)throw problem;throw new ProjectApplicationError('STORAGE_FAILED','voice original read');}
  }
  async put(input:VoiceCastingRecord):Promise<Readonly<VoiceCastingRecord>>{
    const record=captureVoiceCastingRecord(input),key=this.key(voiceCastingRecordKey(record.preparation)),plan=record.preparation;
    return projectCommandTransaction(this.pool,'voice preparation save',async client=>{
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['camery_voice_casting:'+voiceCastingRecordDigest({tenantId:key.tenantId,projectKey:key.projectKey})]);
      const previous=await selected(client,key);
      if(previous){const original=decode(previous,key,true);if(original.preparation.commandDigest!==plan.commandDigest)throw new ProjectApplicationError('CONFLICT','voice original command changed');return original;}
      await assertVoiceCastingSource(client,key,plan);
      await client.query('INSERT INTO camery_voice_casting.preparations(tenant_id,project_key,preparation_id,subject_id,principal_kind,ir_author_id,ir_tenant_id,ir_project_id,command_digest,record_digest,created_at,record) VALUES($1,$2,$3,$4,\'user\',$5,$6,$7,$8,$9,$10,$11::jsonb)',[...values(key),key.subjectId,key.authorId,key.target.tenantId,key.target.projectId,plan.commandDigest,record.recordDigest,record.createdAt,projectCommandJson(record,VOICE_CASTING_RECORD_BYTES,'voice stored original')]);
      await client.query('INSERT INTO camery_voice_casting.identities(tenant_id,project_key,identity_id,preparation_id,role,candidate_index) VALUES($1,$2,$3,$3,\'preparation\',NULL)',values(key));
      for(const candidate of plan.candidates)await client.query('INSERT INTO camery_voice_casting.identities(tenant_id,project_key,identity_id,preparation_id,role,candidate_index) VALUES($1,$2,$3,$4,\'candidate\',$5)',[key.tenantId,key.projectKey,candidate.id,key.preparationId,candidate.index]);
      const saved=await selected(client,key);if(!saved)throw new ProjectApplicationError('STORAGE_FAILED','voice saved record missing');
      const actual=decode(saved,key);if(actual.recordDigest!==record.recordDigest)throw new ProjectApplicationError('STORAGE_FAILED','voice actual saved record');return actual;
    });
  }
}
