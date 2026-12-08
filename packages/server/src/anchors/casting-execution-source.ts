import type {Pool,PoolClient} from 'pg';
import {decodeBudgetProject,decodeBudgetAllocation,budgetTaskFingerprint} from '@camery/agents/node';
import {AnchorCastingTaskReferenceSchema,ANCHOR_CASTING_WORKFLOW,ANCHOR_CASTING_WORKFLOW_VERSION,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {readCastingPreparationInTransaction,assertCastingSource} from './casting-store.js';
import {readCastingLaunchInTransaction} from './casting-launch-store.js';
import {castingReferenceKey} from './casting-workflow.js';
import {castingTaskId,originalCastingLaunch} from './casting-launch-record.js';
import {captureCastingRecord,type CastingRecord} from './casting-record.js';
import {CastingExecutionFrameSchema} from './casting-execution.js';

type ProjectRow=Parameters<typeof decodeBudgetProject>[0];
type AllocationRow=Parameters<typeof decodeBudgetAllocation>[0];
type TaskRow=Parameters<typeof budgetTaskFingerprint>[0];
const hash=(value:unknown)=>projectCommandDigest(value,1_048_576,'casting worker source identity');
/** Reads actual original rows and current shared allocation. No default record, budget, queue task or image is created. */
export class PostgresCastingExecutionSource{
  constructor(private readonly pool:Pool){}
  async load(input:AnchorCastingTaskReference,signal:AbortSignal){
    const reference=captureProjectCommand(AnchorCastingTaskReferenceSchema,input,'casting worker original source',8192);signal.throwIfAborted();
    return projectCommandTransaction(this.pool,'casting execution original read',client=>this.readUsing(client,reference,signal));
  }
  private async readUsing(client:PoolClient,reference:AnchorCastingTaskReference,signal:AbortSignal){
      const key=castingReferenceKey(reference),taskId=castingTaskId(reference);
      const record=await readCastingPreparationInTransaction(client,key);signal.throwIfAborted();
      const launch=await readCastingLaunchInTransaction(client,key);signal.throwIfAborted();
      if(!record||!launch)throw new ProjectApplicationError('NOT_FOUND','casting original preparation and launch');originalCastingLaunch(launch.receipt,record);
      if(hash(launch.receipt.reference)!==hash(reference))throw new ProjectApplicationError('STORAGE_FAILED','casting original execution reference');
      const projects=await client.query<ProjectRow>('SELECT * FROM camery_agents.budget_projects WHERE tenant_id=$1 AND project_id=$2',[key.tenantId,key.projectKey]);signal.throwIfAborted();
      if(projects.rows.length!==1)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','casting actual project budget');const project=decodeBudgetProject(projects.rows[0]!);
      const allocations=await client.query<AllocationRow>('SELECT * FROM camery_agents.budget_allocations WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3',[key.tenantId,key.projectKey,taskId]);signal.throwIfAborted();
      if(allocations.rows.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','casting actual task allocation');const allocation=decodeBudgetAllocation(allocations.rows[0]!,project.currency);
      const tasks=await client.query<TaskRow>(`SELECT tenant_id,task_id,workflow,version,input,max_attempts,status,to_char(enqueue_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS enqueue_identity FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2`,[key.tenantId,taskId]);signal.throwIfAborted();
      const task=tasks.rows[0];if(tasks.rows.length!==1||!task||task.workflow!==ANCHOR_CASTING_WORKFLOW||task.version!==ANCHOR_CASTING_WORKFLOW_VERSION||task.max_attempts!==1||hash(task.input)!==hash(reference)||allocation.state!=='held'||budgetTaskFingerprint(task)!==allocation.taskFingerprint||hash(allocation)!==hash(launch.allocation))throw new ProjectApplicationError('CONFLICT','casting current held allocation and original task');
      return captureProjectCommand(CastingExecutionFrameSchema,{record,launch,allocation},'casting actual execution frame',21_110_784);
  }
  /** Called only while the durable owner holds this exact task row; settlement follows the same task-first order. */
  async assertResumeInTransaction(client:PoolClient,input:AnchorCastingTaskReference,signal:AbortSignal):Promise<void>{
    const reference=captureProjectCommand(AnchorCastingTaskReferenceSchema,input,'casting original replay source',8192);signal.throwIfAborted();await this.readUsing(client,reference,signal);signal.throwIfAborted();
  }
  async isCurrent(input:AnchorCastingTaskReference,recordInput:CastingRecord,signal:AbortSignal):Promise<boolean>{
    const reference=captureProjectCommand(AnchorCastingTaskReferenceSchema,input,'casting submission freshness reference',8192),key=castingReferenceKey(reference),record=captureCastingRecord(recordInput,key);signal.throwIfAborted();
    if(record.recordDigest!==reference.recordDigest||record.preparation.digest!==reference.preparationDigest)throw new ProjectApplicationError('CONFLICT','casting submission original preparation');
    try{return await projectCommandTransaction(this.pool,'casting pre-submit native source',async client=>{signal.throwIfAborted();await assertCastingSource(client,key,record.preparation.source);signal.throwIfAborted();return true;});}
    catch(error){if(error instanceof ProjectApplicationError&&['SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','CONFLICT'].includes(error.code))return false;throw error;}
  }
}
