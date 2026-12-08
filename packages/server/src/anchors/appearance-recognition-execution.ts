import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {StoryboardPackage} from '@camery/ir';
import {ModelReceiptSchema} from '@camery/methods';
import {UsageSchema,meterModelUsage} from '@camery/agents';
import {decodeBudgetProject,decodeBudgetAllocation,budgetTaskFingerprint} from '@camery/agents/node';
import {stepIdempotencyKey} from '@camery/durable';
import {AppearanceRecognitionOutputSchema} from '@camery/ir/appearance-recognition';
import {AppearanceRecognitionTaskReferenceSchema,APPEARANCE_RECOGNITION_WORKFLOW,APPEARANCE_RECOGNITION_WORKFLOW_VERSION,type AppearanceRecognitionTaskReference} from '@camery/ir/appearance-recognition-run';
import {captureProjectCommand,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {readAppearanceRecognitionRunInTransaction} from './appearance-recognition-store.js';
import {appearanceRecognitionDigest as hash,appearanceRecognitionReference,appearanceRecognitionTaskId,type AppearanceRecognitionRecord} from './appearance-recognition-record.js';
import {createAppearanceRecognitionSource} from './appearance-recognition-source.js';
import {createAppearanceRecognitionPolicy} from './appearance-recognition-policy.js';
import {APPEARANCE_RECOGNITION_RESULT_BYTES,APPEARANCE_RECOGNITION_PERSIST_STEP,appearanceRecognitionReferenceKey,appearanceRecognitionCallId,appearanceRecognitionResultDigest as resultHash,captureAppearanceRecognitionResult,appearanceRecognitionResultReference} from './appearance-recognition-result.js';

type ProjectRow=Parameters<typeof decodeBudgetProject>[0];
type AllocationRow=Parameters<typeof decodeBudgetAllocation>[0];
type TaskRow=Parameters<typeof budgetTaskFingerprint>[0]&{owner:string|null;live:boolean;fence:number;attempts:number;output:unknown};
type ResultRow={run_digest:string;task_id:string;source_digest:string;generated_digest:string;record:unknown};
type StepRow={kind:string;status:string;position:number;input:unknown;output:unknown;fingerprint:string;idempotency_key:string};
const Completion=z.strictObject({kind:z.literal('result'),output:z.strictObject({kind:z.literal('finish'),output:AppearanceRecognitionOutputSchema}),usage:UsageSchema,outcome:z.enum(['completed','not_applicable']),modelCall:ModelReceiptSchema});
function fail(code:'CONFLICT'|'STORAGE_FAILED'|'NOT_FOUND',context:string):never{throw new ProjectApplicationError(code,'appearance recognition execution '+context);}
/** Actual DB proof only. A local model/source receipt cannot authorize insertion through this adapter. */
export class PostgresAppearanceRecognitionExecution{
  private readonly tenantId:string;
  constructor(private readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema.shape.tenantId,tenantId,'appearance recognition worker tenant',1024);}
  private reference(input:unknown){const reference=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,input,'appearance recognition worker reference',8192);if(reference.tenantId!==this.tenantId)fail('NOT_FOUND','tenant');return reference;}
  private async frame(client:PoolClient,reference:AppearanceRecognitionTaskReference,signal:AbortSignal,update=false){
    signal.throwIfAborted();const key=appearanceRecognitionReferenceKey(reference),record=await readAppearanceRecognitionRunInTransaction(client,key);if(!record)fail('NOT_FOUND','original run');if(hash(appearanceRecognitionReference(record.run))!==hash(reference))fail('CONFLICT','complete original reference');const taskId=appearanceRecognitionTaskId(key);
    const tasks=await client.query<TaskRow>(`SELECT tenant_id,task_id,workflow,version,input,max_attempts,status,owner,fence,attempts,output,COALESCE(lease_until>clock_timestamp(),false) AS live,to_char(enqueue_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS enqueue_identity FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2 FOR ${update?'UPDATE':'SHARE'}`,[key.tenantId,taskId]);signal.throwIfAborted();const task=tasks.rows[0];
    if(tasks.rows.length!==1||!task||task.workflow!==APPEARANCE_RECOGNITION_WORKFLOW||task.version!==APPEARANCE_RECOGNITION_WORKFLOW_VERSION||task.max_attempts!==1||hash(task.input)!==hash(reference))fail('CONFLICT','actual original task');
    const projects=await client.query<ProjectRow>('SELECT * FROM camery_agents.budget_projects WHERE tenant_id=$1 AND project_id=$2',[key.tenantId,key.projectKey]);if(projects.rows.length!==1)fail('NOT_FOUND','actual project budget');const project=decodeBudgetProject(projects.rows[0]!);
    const allocations=await client.query<AllocationRow>('SELECT * FROM camery_agents.budget_allocations WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3',[key.tenantId,key.projectKey,taskId]);if(allocations.rows.length!==1)fail('STORAGE_FAILED','actual original allocation');const allocation=decodeBudgetAllocation(allocations.rows[0]!,project.currency),{state:_,confirmation:__,...actual}=allocation,{state:___,confirmation:____,...original}=record.allocation;
    if(hash(actual)!==hash(original)||allocation.taskFingerprint!==budgetTaskFingerprint(task))fail('CONFLICT','original allocation and task fingerprint');signal.throwIfAborted();return {key,record,taskId,task,allocation};
  }
  private async result(client:PoolClient,record:AppearanceRecognitionRecord){
    const key=record.run.key,rows=await client.query<ResultRow>('SELECT run_digest,task_id,source_digest,generated_digest,record FROM camery_appearance.recognition_results WHERE tenant_id=$1 AND project_key=$2 AND run_id=$3',[key.tenantId,key.projectKey,key.runId]);if(rows.rows.length>1)fail('STORAGE_FAILED','duplicate result');const row=rows.rows[0];if(!row)return null;const candidate=captureAppearanceRecognitionResult(record,row.record);
    if(row.run_digest!==record.run.digest||row.task_id!==record.receipt.task.id||row.source_digest!==record.run.source.digest||row.generated_digest!==candidate.digest)fail('STORAGE_FAILED','stored result columns');return candidate;
  }
  /** Caller-owned task-locked observation. Internal evidence only; never serialize this full frame through HTTP. */
  async observeInTransaction(client:PoolClient,input:AppearanceRecognitionTaskReference,signal:AbortSignal){const reference=this.reference(input),frame=await this.frame(client,reference,signal),candidate=await this.result(client,frame.record);if(candidate)await this.completed(client,frame.record,candidate);signal.throwIfAborted();return {...frame,candidate};}
  async load(input:AppearanceRecognitionTaskReference,signal:AbortSignal){const reference=this.reference(input);signal.throwIfAborted();return projectCommandTransaction(this.pool,'appearance recognition actual execution read',async client=>{const {record,candidate}=await this.observeInTransaction(client,reference,signal);return {record,candidate};});}
  private async decision(client:PoolClient,record:AppearanceRecognitionRecord,status:'running'|'completed'){
    const key=record.run.key,kind=record.run.profile.execution.evidence==='live_model'?'external':'replayable',policy=createAppearanceRecognitionPolicy(record,{async run(){throw new Error('Journal policy compilation cannot invoke a model');}}),rows=await client.query<StepRow>('SELECT kind,status,position,input,output,fingerprint,idempotency_key FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key=\'agent.0.decision\'',[key.tenantId,record.receipt.task.id]),row=rows.rows[0];
    if(rows.rows.length!==1||!row||row.kind!==kind||row.status!==status||row.position!==2||row.idempotency_key!==appearanceRecognitionCallId(key)||hash(row.input)!==hash(policy.decisionInput)||row.fingerprint!==hash({kind,input:policy.decisionInput}))fail('CONFLICT','actual original decision journal');return row;
  }
  private async completed(client:PoolClient,record:AppearanceRecognitionRecord,candidate:ReturnType<typeof captureAppearanceRecognitionResult>){
    const decision=await this.decision(client,record,'completed'),completion=captureProjectCommand(Completion,decision.output,'actual completed recognition decision',1_048_576),live=record.run.profile.execution.evidence==='live_model';
    if(completion.outcome!==(live?'completed':'not_applicable')||resultHash(completion.output.output)!==candidate.outputDigest||hash(completion.modelCall)!==hash(candidate.model)||hash(completion.usage)!==hash(meterModelUsage(candidate.model.usage,record.run.profile.execution.pricing,live).usage))fail('CONFLICT','paid result and actual decision completion');
  }
  private async live(client:PoolClient,record:AppearanceRecognitionRecord){const rows=await client.query<{live:boolean}>("SELECT status='running' AND owner IS NOT NULL AND COALESCE(lease_until>clock_timestamp(),false) AS live FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2",[record.run.key.tenantId,record.receipt.task.id]);if(rows.rows.length!==1||rows.rows[0]!.live!==true)fail('CONFLICT','current live task boundary');}
  /** New paid work only. Release all DB locks before session/model invocation; historical result retention does not call this. */
  async assertReady(input:AppearanceRecognitionTaskReference,signal:AbortSignal):Promise<void>{
    const reference=this.reference(input);await projectCommandTransaction(this.pool,'appearance recognition pre-call actual source',async client=>{
      const {key,record,task,allocation}=await this.frame(client,reference,signal);if(task.status!=='running'||task.owner===null||!task.live||allocation.state!=='held'||hash(allocation)!==hash(record.allocation)||await this.result(client,record))fail('CONFLICT','new call requires live original and held budget');await this.decision(client,record,'running');
      const rows=await client.query<{package_id:string;head_revision:string;write_version:string;package:unknown}>('SELECT v.package_id,v.head_revision::text,v.write_version::text,s.package FROM camery_projects.projects p JOIN camery_versioning.projects v ON v.tenant_id=p.ir_tenant_id AND v.project_id=p.ir_project_id JOIN camery_versioning.snapshots s ON s.tenant_id=v.tenant_id AND s.project_id=v.project_id AND s.revision=v.head_revision WHERE p.tenant_id=$1 AND p.project_id=$2 AND p.ir_tenant_id=$3 AND p.ir_project_id=$4 FOR SHARE OF p,v',[key.tenantId,key.projectKey,key.target.tenantId,key.target.projectId]),row=rows.rows[0],command=record.run.command.source;
      if(rows.rows.length!==1||!row||row.package_id!==command.expectedPackageId||row.head_revision!==String(command.expectedSnapshotRevision)||row.write_version!==String(command.expectedWriteVersion))fail('CONFLICT','current native source tuple');
      const actors=await client.query<{ir_actor_id:string}>('SELECT ir_actor_id FROM camery_projects.principals WHERE tenant_id=$1 AND principal_kind=\'user\' AND principal_key=$2 AND ir_tenant_id=$3 FOR SHARE',[key.tenantId,key.subjectId,key.target.tenantId]);if(actors.rows.length!==1||actors.rows[0]!.ir_actor_id!==key.authorId)fail('CONFLICT','current original author');
      const head=captureProjectCommand(StoryboardPackage,row.package,'appearance recognition current adopted source',67_108_864),source=createAppearanceRecognitionSource({head,command,tenantId:key.tenantId,projectKey:key.projectKey,subjectId:key.subjectId,nativeTenantId:key.target.tenantId});if(source.digest!==record.run.source.digest)fail('CONFLICT','current complete source');await this.live(client,record);signal.throwIfAborted();
    });
  }
  /** Save only the actual completed decision, even if native source has since advanced. No fresh generation or adoption. */
  async save(input:AppearanceRecognitionTaskReference,candidateInput:unknown,persistCallId:string,signal:AbortSignal){
    const reference=this.reference(input),captured=captureProjectCommand(z.unknown(),candidateInput,'appearance recognition captured original result',APPEARANCE_RECOGNITION_RESULT_BYTES);signal.throwIfAborted();
    return projectCommandTransaction(this.pool,'appearance recognition immutable result save',async client=>{
      const {record,key,task}=await this.frame(client,reference,signal,true),candidate=captureAppearanceRecognitionResult(record,captured),prior=await this.result(client,record);
      if(prior){if(resultHash(prior)!==resultHash(candidate))fail('CONFLICT','immutable original result');return prior;}
      if(task.status!=='running'||task.owner===null||!task.live||persistCallId!==stepIdempotencyKey({tenantId:key.tenantId,taskId:record.receipt.task.id},APPEARANCE_RECOGNITION_PERSIST_STEP))fail('CONFLICT','live result persistence boundary');
      await this.completed(client,record,candidate);
      const resultReference=appearanceRecognitionResultReference(reference,candidate),steps=await client.query<StepRow>('SELECT kind,status,position,input,output,fingerprint,idempotency_key FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND step_key=$3',[key.tenantId,record.receipt.task.id,APPEARANCE_RECOGNITION_PERSIST_STEP]),step=steps.rows[0];
      if(steps.rows.length!==1||!step||step.kind!=='replayable'||step.status!=='running'||step.position!==3||step.idempotency_key!==persistCallId||hash(step.input)!==hash(resultReference)||step.fingerprint!==hash({kind:'replayable',input:resultReference}))fail('CONFLICT','actual open result persistence step');
      await this.live(client,record);signal.throwIfAborted();await client.query('INSERT INTO camery_appearance.recognition_results(tenant_id,project_key,run_id,run_digest,task_id,source_digest,generated_digest,record) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',[key.tenantId,key.projectKey,key.runId,reference.runDigest,record.receipt.task.id,candidate.source.digest,candidate.digest,projectCommandJson(candidate,APPEARANCE_RECOGNITION_RESULT_BYTES)]);
      const actual=await this.result(client,record);if(!actual||resultHash(actual)!==resultHash(candidate))fail('STORAGE_FAILED','actual result readback');signal.throwIfAborted();return actual;
    });
  }
}
