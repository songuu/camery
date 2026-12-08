import type {Pool,PoolClient} from 'pg';
import {PostgresVersionStore} from '@camery/versioning/node';
import {StableId} from '@camery/ir';
import {ProjectApplicationError} from './intent-contracts.js';
import {projectCommandTransaction} from './project-command-transaction.js';
import {captureInitializationScope,captureInitializationCommand,captureInitializationRecord,initializationDigest,ProjectInitializationBindingSchema,ProjectInitializationRecordSchema,type ProjectInitializationScope,type ProjectInitializationBinding,type ProjectInitializationRecord} from './project-initialization-contracts.js';
import {initialProjectSnapshot} from './project-initialization-template.js';

type Reader=Pick<Pool,'query'>;
interface BindingRow{tenant_id:string;ir_tenant_id:string;principal_key:string|null;ir_actor_id:string|null;actor_tenant:string|null;ir_project_id:string|null}
interface OriginalRow{record:unknown;command_digest:string;record_digest:string;subject_id:string;ir_tenant_id:string|null;ir_project_id:string|null;package_id:string|null;initial_revision:string|null;package:unknown}

/** Explicit trusted installer, never the ordinary project runtime. It does not grant business access or register actors. */
export class ProjectInitializationInstaller{
  private readonly versions:PostgresVersionStore;
  constructor(private readonly pool:Pool,private readonly newId:()=>string,private readonly now:()=>string=()=>new Date().toISOString()){this.versions=new PostgresVersionStore(pool);}
  private async binding(reader:Reader,scope:ProjectInitializationScope,locking=false):Promise<ProjectInitializationBinding>{
    const rows=await reader.query<BindingRow>(`SELECT t.tenant_id,t.ir_tenant_id,a.principal_key,a.ir_actor_id,a.ir_tenant_id AS actor_tenant,p.ir_project_id FROM camery_projects.tenants t LEFT JOIN camery_projects.principals a ON a.tenant_id=t.tenant_id AND a.ir_tenant_id=t.ir_tenant_id AND a.principal_kind='user' AND a.principal_key=$3 LEFT JOIN camery_projects.projects p ON p.tenant_id=t.tenant_id AND p.project_id=$2 WHERE t.tenant_id=$1${locking?' FOR KEY SHARE OF t':''}`,[scope.tenantId,scope.projectKey,scope.subjectId]);
    if(rows.rows.length===0)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','project initialization registered tenant required');
    if(rows.rows.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','project initialization duplicate binding');const row=rows.rows[0]!;
    if(row.tenant_id!==scope.tenantId||row.ir_project_id!==null)throw new ProjectApplicationError('CONFLICT','project initialization already bound');
    if(row.principal_key!==scope.subjectId||row.ir_actor_id===null||row.actor_tenant!==row.ir_tenant_id)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','project initialization registered human required');
    if(locking){const actor=await reader.query<{ir_tenant_id:string;ir_actor_id:string}>("SELECT ir_tenant_id,ir_actor_id FROM camery_projects.principals WHERE tenant_id=$1 AND principal_kind='user' AND principal_key=$2 FOR KEY SHARE",[scope.tenantId,scope.subjectId]);if(actor.rows.length!==1||actor.rows[0]!.ir_tenant_id!==row.ir_tenant_id||actor.rows[0]!.ir_actor_id!==row.ir_actor_id)throw new ProjectApplicationError('CONFLICT','project initialization actor changed');}
    const body={...scope,version:1 as const,nativeTenantId:row.ir_tenant_id,nativeActorId:row.ir_actor_id,template:'studio-fiction-empty-v1' as const,availability:'unbound_project' as const,readOnly:true as const};
    const result=ProjectInitializationBindingSchema.safeParse({...body,bindingDigest:initializationDigest(body)});if(!result.success)throw new ProjectApplicationError('STORAGE_FAILED','project initialization stored native identity');return result.data;
  }
  private async original(reader:Reader,scope:ProjectInitializationScope,initializationId:string):Promise<ProjectInitializationRecord|null>{
    const result=await reader.query<OriginalRow>('SELECT j.record,j.command_digest,j.record_digest,j.subject_id,p.ir_tenant_id,p.ir_project_id,v.package_id,v.initial_revision::text,s.package FROM camery_projects.project_initializations j LEFT JOIN camery_projects.projects p ON p.tenant_id=j.tenant_id AND p.project_id=j.project_id LEFT JOIN camery_versioning.projects v ON v.tenant_id=p.ir_tenant_id AND v.project_id=p.ir_project_id LEFT JOIN camery_versioning.snapshots s ON s.tenant_id=v.tenant_id AND s.project_id=v.project_id AND s.revision=v.initial_revision WHERE j.tenant_id=$1 AND j.project_id=$2 AND j.initialization_id=$3',[scope.tenantId,scope.projectKey,initializationId]);
    if(result.rows.length===0)return null;if(result.rows.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','project initialization duplicate record');const row=result.rows[0]!,record=captureInitializationRecord(row.record);
    if(record.tenantId!==scope.tenantId||record.projectKey!==scope.projectKey||record.subjectId!==scope.subjectId||row.subject_id!==scope.subjectId||record.command.initializationId!==initializationId)throw new ProjectApplicationError('CONFLICT','project initialization original owner or command');
    try{if(row.command_digest!==record.commandDigest||row.record_digest!==record.recordDigest||row.ir_tenant_id!==record.binding.nativeTenantId||row.ir_project_id!==record.nativeProjectId||row.package_id!==record.packageId||row.initial_revision!=='1'||initializationDigest(row.package)!==record.snapshotDigest||initializationDigest(initialProjectSnapshot(record.command,record.binding,record.nativeProjectId,record.packageId))!==record.snapshotDigest)throw new Error();}catch{throw new ProjectApplicationError('STORAGE_FAILED','project initialization original snapshot proof');}
    return record;
  }
  async prepare(input:unknown):Promise<ProjectInitializationBinding>{const scope=captureInitializationScope(input);try{return await this.binding(this.pool,scope);}catch(error){if(error instanceof ProjectApplicationError)throw error;throw new ProjectApplicationError('STORAGE_FAILED','project initialization prepare');}}
  async record(input:unknown,commandInput:unknown):Promise<ProjectInitializationRecord>{const scope=captureInitializationScope(input),command=captureInitializationCommand(commandInput);try{const record=await this.original(this.pool,scope,command.initializationId);if(!record)throw new ProjectApplicationError('NOT_FOUND','project initialization original record');if(record.commandDigest!==initializationDigest(command))throw new ProjectApplicationError('CONFLICT','project initialization original command');return record;}catch(error){if(error instanceof ProjectApplicationError)throw error;throw new ProjectApplicationError('STORAGE_FAILED','project initialization record');}}
  async initialize(input:unknown,commandInput:unknown):Promise<ProjectInitializationRecord>{
    const scope=captureInitializationScope(input),command=captureInitializationCommand(commandInput),commandDigest=initializationDigest(command);
    return projectCommandTransaction(this.pool,'project initialization',async(client:PoolClient)=>{
      // Match the existing registrar's project lock so two trusted installation paths cannot race one mapping.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['camery_projects:identity','project',scope.tenantId,scope.projectKey])]);
      const prior=await this.original(client,scope,command.initializationId);if(prior){if(prior.commandDigest!==commandDigest)throw new ProjectApplicationError('CONFLICT','project initialization replay command');return prior;}
      const binding=await this.binding(client,scope,true);if(binding.bindingDigest!==command.expectedBindingDigest)throw new ProjectApplicationError('CONFLICT','project initialization binding changed');
      const nativeProjectId=this.newId(),packageId=this.newId();if(!StableId.safeParse(nativeProjectId).success||nativeProjectId.length!==26||!StableId.safeParse(packageId).success||packageId.length!==26||nativeProjectId===packageId||[binding.nativeActorId,binding.nativeTenantId].some(id=>id===nativeProjectId||id===packageId))throw new ProjectApplicationError('STORAGE_FAILED','project initialization identity allocation');
      const snapshot=initialProjectSnapshot(command,binding,nativeProjectId,packageId),stored=await this.versions.initializeNewInTransaction(client,{tenantId:binding.nativeTenantId,projectId:nativeProjectId},snapshot);
      if(stored.writeVersion!==1||stored.state.head.revision.number!==1||initializationDigest(stored.state.head)!==initializationDigest(snapshot))throw new ProjectApplicationError('CONFLICT','project initialization native baseline');
      await client.query('INSERT INTO camery_projects.projects(tenant_id,project_id,ir_tenant_id,ir_project_id) VALUES($1,$2,$3,$4)',[scope.tenantId,scope.projectKey,binding.nativeTenantId,nativeProjectId]);
      const body={...scope,version:1 as const,command,commandDigest,binding,nativeProjectId,packageId,initialSchemaVersion:'0.8.0-draft' as const,initialSnapshotRevision:1 as const,initialWriteVersion:1 as const,snapshotDigest:initializationDigest(snapshot),registeredAt:this.now(),sourceStatus:'historical_project_initialization' as const},parsed=ProjectInitializationRecordSchema.safeParse({...body,recordDigest:initializationDigest(body)});if(!parsed.success)throw new ProjectApplicationError('STORAGE_FAILED','project initialization receipt');const record=captureInitializationRecord(parsed.data);
      await client.query('INSERT INTO camery_projects.project_initializations(tenant_id,project_id,initialization_id,subject_id,command_digest,record_digest,record) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',[scope.tenantId,scope.projectKey,command.initializationId,scope.subjectId,commandDigest,record.recordDigest,JSON.stringify(record)]);
      const confirmed=await this.original(client,scope,command.initializationId);if(!confirmed||confirmed.recordDigest!==record.recordDigest)throw new ProjectApplicationError('STORAGE_FAILED','project initialization stored receipt');return confirmed;
    });
  }
}
