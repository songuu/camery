import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {StoryboardPackage} from '@camery/ir';
import {PostgresDurableStore,DurableError} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {BudgetLedgerError} from '@camery/agents';
import {AppearanceRecognitionError} from '@camery/ir/appearance-recognition';
import {AppearanceRecognitionStartCommandSchema,AppearanceRecognitionLaunchReceiptSchema,APPEARANCE_RECOGNITION_WORKFLOW,APPEARANCE_RECOGNITION_WORKFLOW_VERSION,APPEARANCE_RECOGNITION_LAUNCH_BYTES} from '@camery/ir/appearance-recognition-run';
import {prepareAppearanceRecognition} from '@camery/script/appearance/node';
import {captureProjectCommand,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {createAppearanceRecognitionSource} from './appearance-recognition-source.js';
import {AppearanceRecognitionKeySchema,AppearanceRecognitionProfileSchema,AppearanceRecognitionRunSchema,APPEARANCE_RECOGNITION_RECORD_BYTES,appearanceRecognitionDigest as hash,appearanceRecognitionAgent,appearanceRecognitionReference,appearanceRecognitionTaskId,appearanceRecognitionAllocationId,captureAppearanceRecognitionRecord,type AppearanceRecognitionKey,type AppearanceRecognitionRecord} from './appearance-recognition-record.js';

const Start=z.strictObject({key:AppearanceRecognitionKeySchema,command:AppearanceRecognitionStartCommandSchema,createdAt:z.iso.datetime({precision:3})});
const Installation=z.strictObject({tenantId:AppearanceRecognitionKeySchema.shape.tenantId,startsEnabled:z.boolean().default(false),profiles:z.array(AppearanceRecognitionProfileSchema).max(32).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length)});
type Row={tenant_id:string;project_key:string;run_id:string;subject_id:string;ir_author_id:string;ir_tenant_id:string;ir_project_id:string;command_digest:string;run_digest:string;source_digest:string;task_id:string;allocation_id:string;record_digest:string;created_at:Date|string;record:unknown};
const columns='tenant_id,project_key,run_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,command_digest,run_digest,source_digest,task_id,allocation_id,record_digest,created_at,record';
function decode(row:Row,key:AppearanceRecognitionKey){
  if(row.subject_id!==key.subjectId||row.ir_author_id!==key.authorId||row.ir_tenant_id!==key.target.tenantId||row.ir_project_id!==key.target.projectId)throw new ProjectApplicationError('NOT_FOUND','appearance recognition original owner');
  const record=captureAppearanceRecognitionRecord(row.record,key),r=record.receipt,createdAt=row.created_at instanceof Date?row.created_at.toISOString():row.created_at;
  if(row.tenant_id!==key.tenantId||row.project_key!==key.projectKey||row.run_id!==key.runId||row.command_digest!==r.commandDigest||row.run_digest!==record.run.digest||row.source_digest!==r.sourceDigest||row.task_id!==r.task.id||row.allocation_id!==r.budget.allocationId||row.record_digest!==record.recordDigest||createdAt!==r.createdAt)throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition stored columns');return record;
}
async function selected(client:Pick<PoolClient,'query'>,key:AppearanceRecognitionKey):Promise<AppearanceRecognitionRecord|null>{
  const result=await client.query<Row>(`SELECT ${columns} FROM camery_appearance.recognition_runs WHERE tenant_id=$1 AND project_key=$2 AND run_id=$3`,[key.tenantId,key.projectKey,key.runId]);if(result.rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition duplicate run');return result.rows[0]?decode(result.rows[0],key):null;
}
/** Read an original on the caller's existing transaction; no pool checkout, begin/commit or source refresh. */
export async function readAppearanceRecognitionRunInTransaction(client:PoolClient,input:AppearanceRecognitionKey){return selected(client,captureProjectCommand(AppearanceRecognitionKeySchema,input,'appearance recognition transaction key',4096));}
/** Explicit trusted-host composition. Constructors do not read configs, connect, migrate or start workers. */
export class PostgresAppearanceRecognitionStore{
  private readonly config:z.infer<typeof Installation>;
  private readonly tasks:PostgresDurableStore;
  private readonly budgets:PostgresBudgetLedger;
  constructor(private readonly pool:Pool,input:z.input<typeof Installation>){this.config=captureProjectCommand(Installation,input,'appearance recognition installed profiles',1_048_576);this.tasks=new PostgresDurableStore(pool);this.budgets=new PostgresBudgetLedger(pool);}
  private key(input:unknown){const key=captureProjectCommand(AppearanceRecognitionKeySchema,input,'appearance recognition original key',4096);if(key.tenantId!==this.config.tenantId)throw new ProjectApplicationError('NOT_FOUND','appearance recognition configured tenant');return key;}
  async find(input:AppearanceRecognitionKey){const key=this.key(input);try{return await selected(this.pool,key);}catch(problem){if(problem instanceof ProjectApplicationError)throw problem;throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition original read');}}
  async start(input:z.infer<typeof Start>):Promise<AppearanceRecognitionRecord>{
    const request=captureProjectCommand(Start,input,'appearance recognition original start',APPEARANCE_RECOGNITION_LAUNCH_BYTES),key=this.key(request.key),command=request.command;if(key.runId!==command.runId||key.target.projectId!==command.source.expectedProjectId)throw new ProjectApplicationError('CONFLICT','appearance recognition start target');
    return projectCommandTransaction(this.pool,'appearance recognition atomic launch',async client=>{
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['camery_appearance:'+hash({tenantId:key.tenantId,projectKey:key.projectKey})]);
      const original=await selected(client,key);if(original){if(original.receipt.commandDigest!==hash(command))throw new ProjectApplicationError('CONFLICT','appearance recognition original command changed');return original;}
      if(!this.config.startsEnabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','appearance recognition new runs disabled');
      const profile=this.config.profiles.find(row=>row.id===command.profileId);if(!profile||hash(profile)!==command.expectedProfileDigest)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','appearance recognition installed profile pin');
      // Freeze mapping and native CAS before the task -> project budget -> allocation lock chain.
      const sourceRows=await client.query<{package_id:string;head_revision:string;write_version:string;package:unknown}>('SELECT v.package_id,v.head_revision::text,v.write_version::text,s.package FROM camery_projects.projects p JOIN camery_versioning.projects v ON v.tenant_id=p.ir_tenant_id AND v.project_id=p.ir_project_id JOIN camery_versioning.snapshots s ON s.tenant_id=v.tenant_id AND s.project_id=v.project_id AND s.revision=v.head_revision WHERE p.tenant_id=$1 AND p.project_id=$2 AND p.ir_tenant_id=$3 AND p.ir_project_id=$4 FOR SHARE OF p,v',[key.tenantId,key.projectKey,key.target.tenantId,key.target.projectId]);
      const actual=sourceRows.rows[0];if(sourceRows.rows.length!==1||!actual)throw new ProjectApplicationError('CONFLICT','appearance recognition actual native mapping');
      if(actual.head_revision!==String(command.source.expectedSnapshotRevision)||actual.package_id!==command.source.expectedPackageId)throw new ProjectApplicationError('SNAPSHOT_STALE','appearance recognition launch source');if(actual.write_version!==String(command.source.expectedWriteVersion))throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','appearance recognition launch write version');
      const actors=await client.query<{ir_actor_id:string}>('SELECT ir_actor_id FROM camery_projects.principals WHERE tenant_id=$1 AND principal_kind=\'user\' AND principal_key=$2 AND ir_tenant_id=$3 FOR SHARE',[key.tenantId,key.subjectId,key.target.tenantId]);if(actors.rows.length!==1||actors.rows[0]!.ir_actor_id!==key.authorId)throw new ProjectApplicationError('CONFLICT','appearance recognition actual original author');
      try{
        const head=captureProjectCommand(StoryboardPackage,actual.package,'appearance recognition actual native snapshot',67_108_864),source=createAppearanceRecognitionSource({head,command:command.source,tenantId:key.tenantId,projectKey:key.projectKey,subjectId:key.subjectId,nativeTenantId:key.target.tenantId});if(source.digest!==command.expectedSourceDigest)throw new ProjectApplicationError('CONFLICT','appearance recognition actual original source digest');
        const prepared=prepareAppearanceRecognition(source),runBody={contractVersion:1,key,command,source,profile,method:prepared.method,inputDigest:prepared.inputDigest,createdAt:request.createdAt},run=captureProjectCommand(AppearanceRecognitionRunSchema,{...runBody,digest:hash(runBody)},'complete original appearance recognition run',APPEARANCE_RECOGNITION_RECORD_BYTES),reference=appearanceRecognitionReference(run),taskId=appearanceRecognitionTaskId(key),owner=appearanceRecognitionAgent(profile,prepared.method),allocationId=appearanceRecognitionAllocationId(reference);
        const task=await this.tasks.enqueueInTransaction(client,{tenantId:key.tenantId,taskId,workflow:APPEARANCE_RECOGNITION_WORKFLOW,version:APPEARANCE_RECOGNITION_WORKFLOW_VERSION,input:reference,maxAttempts:1,availableAt:new Date(request.createdAt)});if(task.status!=='queued'||task.fence!==0||task.attempts!==0||hash(task.input)!==hash(reference))throw new ProjectApplicationError('CONFLICT','appearance recognition task already executed');
        const allocation=await this.budgets.allocateInTransaction(client,{tenantId:key.tenantId,projectId:key.projectKey,taskId,allocationId,agent:owner.agent,budget:owner.budget});if(allocation.state!=='held')throw new ProjectApplicationError('CONFLICT','appearance recognition reservation already settled');
        const receiptBody={contractVersion:1,tenantId:key.tenantId,projectKey:key.projectKey,subjectId:key.subjectId,authorId:key.authorId,command,commandDigest:hash(command),sourceDigest:source.digest,contextDigest:source.contextDigest,profileDigest:command.expectedProfileDigest,method:prepared.method,createdAt:request.createdAt,reference,task:{id:taskId,workflow:APPEARANCE_RECOGNITION_WORKFLOW,version:APPEARANCE_RECOGNITION_WORKFLOW_VERSION,maxAttempts:1,initialStatus:'queued',currentStatus:'not_loaded'},budget:{allocationId,agent:owner.agent,currency:owner.budget.currency,reservedSteps:1,reservedTokens:owner.budget.maxTokens,reservedCostMicros:owner.budget.maxCostMicros,stateAtLaunch:'held',currentState:'not_loaded'},queueAcceptance:'committed',recognitionStateAtLaunch:'not_started',reviewStateAtLaunch:'not_reviewed',nativeEffect:'not_requested',mediaEffect:'not_requested'};
        const receipt=captureProjectCommand(AppearanceRecognitionLaunchReceiptSchema,{...receiptBody,digest:hash(receiptBody)},'appearance recognition immutable launch receipt',APPEARANCE_RECOGNITION_LAUNCH_BYTES),body={run,receipt,allocation,agentDefinition:owner.definition},record=captureAppearanceRecognitionRecord({...body,recordDigest:hash(body)},key);
        await client.query('INSERT INTO camery_appearance.recognition_runs(tenant_id,project_key,run_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,command_digest,run_digest,source_digest,task_id,allocation_id,record_digest,created_at,record) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb)',[key.tenantId,key.projectKey,key.runId,key.subjectId,key.authorId,key.target.tenantId,key.target.projectId,receipt.commandDigest,run.digest,source.digest,taskId,allocationId,record.recordDigest,request.createdAt,projectCommandJson(record,APPEARANCE_RECOGNITION_RECORD_BYTES)]);
        const saved=await selected(client,key);if(!saved||saved.recordDigest!==record.recordDigest)throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition actual saved launch');return saved;
      }catch(problem){
        if(problem instanceof AppearanceRecognitionError)throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':'INVALID_INPUT','appearance recognition launch '+problem.context);
        if(problem instanceof BudgetLedgerError)throw new ProjectApplicationError(problem.code==='PROJECT_BUDGET_NOT_FOUND'?'SOURCE_POLICY_MISSING':['PROJECT_BUDGET_LIMIT','CURRENCY_MISMATCH','ALLOCATION_CONFLICT','ALLOCATION_TOO_LATE','TASK_NOT_ALLOCATABLE'].includes(problem.code)?'CONFLICT':'STORAGE_FAILED','appearance recognition shared budget '+problem.code);
        if(problem instanceof DurableError)throw new ProjectApplicationError(problem.code==='TASK_CONFLICT'?'CONFLICT':'STORAGE_FAILED','appearance recognition durable enqueue '+problem.code);throw problem;
      }
    });
  }
}
