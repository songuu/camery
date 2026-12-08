import type {Pool,PoolClient} from 'pg';
import {decodeBudgetProject,decodeBudgetAllocation,budgetTaskFingerprint} from '@camery/agents/node';
import {VoiceCastingTaskReferenceSchema,VOICE_CASTING_WORKFLOW,VOICE_CASTING_WORKFLOW_VERSION,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {readVoiceCastingPreparationInTransaction,assertVoiceCastingSource} from './voice-casting-store.js';
import {readVoiceCastingLaunchInTransaction} from './voice-casting-launch-store.js';
import {voiceCastingTaskId,originalVoiceCastingLaunch,voiceCastingLaunchBudget} from './voice-casting-launch-record.js';
import {captureVoiceCastingRecord,type VoiceCastingRecord} from './voice-casting-record.js';
import {VOICE_CASTING_FRAME_BYTES,VoiceCastingExecutionFrameSchema,voiceCastingExecutionKey} from './voice-casting-execution.js';

type ProjectRow=Parameters<typeof decodeBudgetProject>[0];
type AllocationRow=Parameters<typeof decodeBudgetAllocation>[0];
type TaskRow=Parameters<typeof budgetTaskFingerprint>[0];
const hash=(value:unknown)=>projectCommandDigest(value,1_048_576,'voice execution original identity');
/** Actual immutable originals plus the current held shared allocation. Constructor performs no SQL or DDL. */
export class PostgresVoiceCastingExecutionSource{
  private readonly tenantId:string;
  constructor(private readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(VoiceCastingTaskReferenceSchema.shape.tenantId,tenantId,'voice execution installed tenant',1024);}
  private capture(input:VoiceCastingTaskReference){const reference=captureProjectCommand(VoiceCastingTaskReferenceSchema,input,'voice original execution reference',8192);if(reference.tenantId!==this.tenantId)throw new ProjectApplicationError('NOT_FOUND','voice execution installed tenant');return reference;}
  async load(input:VoiceCastingTaskReference,signal:AbortSignal){const reference=this.capture(input);signal.throwIfAborted();return projectCommandTransaction(this.pool,'voice execution original read',client=>this.readUsing(client,reference,signal));}
  private async readUsing(client:PoolClient,reference:VoiceCastingTaskReference,signal:AbortSignal){
    const key=voiceCastingExecutionKey(reference),taskId=voiceCastingTaskId(reference),record=await readVoiceCastingPreparationInTransaction(client,key);signal.throwIfAborted();
    const launch=await readVoiceCastingLaunchInTransaction(client,key);signal.throwIfAborted();
    if(!record||!launch)throw new ProjectApplicationError('NOT_FOUND','voice original preparation and launch');originalVoiceCastingLaunch(launch.receipt,record);
    if(hash(launch.receipt.reference)!==hash(reference))throw new ProjectApplicationError('STORAGE_FAILED','voice original task reference');
    const projects=await client.query<ProjectRow>('SELECT * FROM camery_agents.budget_projects WHERE tenant_id=$1 AND project_id=$2',[key.tenantId,key.projectKey]);signal.throwIfAborted();
    if(projects.rows.length!==1)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice actual project budget');const project=decodeBudgetProject(projects.rows[0]!);
    const allocations=await client.query<AllocationRow>('SELECT * FROM camery_agents.budget_allocations WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3',[key.tenantId,key.projectKey,taskId]);signal.throwIfAborted();
    if(allocations.rows.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','voice actual task allocation');const allocation=decodeBudgetAllocation(allocations.rows[0]!,project.currency);
    const tasks=await client.query<TaskRow>(`SELECT tenant_id,task_id,workflow,version,input,max_attempts,status,to_char(enqueue_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS enqueue_identity FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2`,[key.tenantId,taskId]);signal.throwIfAborted();
    const task=tasks.rows[0];if(tasks.rows.length!==1||!task||task.workflow!==VOICE_CASTING_WORKFLOW||task.version!==VOICE_CASTING_WORKFLOW_VERSION||task.max_attempts!==1||hash(task.input)!==hash(reference)||allocation.state!=='held'||budgetTaskFingerprint(task)!==allocation.taskFingerprint||hash(allocation)!==hash(launch.allocation))throw new ProjectApplicationError('CONFLICT','voice current held allocation and original task');
    return captureProjectCommand(VoiceCastingExecutionFrameSchema,{record,launch,allocation},'voice actual execution frame',VOICE_CASTING_FRAME_BYTES);
  }
  /** Caller owns the exact Durable task row. No nested pool transaction or project lock is introduced here. */
  async assertResumeInTransaction(client:PoolClient,input:VoiceCastingTaskReference,signal:AbortSignal):Promise<void>{const reference=this.capture(input);signal.throwIfAborted();await this.readUsing(client,reference,signal);signal.throwIfAborted();}
  async isCurrent(input:VoiceCastingTaskReference,recordInput:VoiceCastingRecord,signal:AbortSignal):Promise<boolean>{
    const reference=this.capture(input),key=voiceCastingExecutionKey(reference),record=captureVoiceCastingRecord(recordInput,key);signal.throwIfAborted();
    if(record.recordDigest!==reference.recordDigest||record.preparation.digest!==reference.preparationDigest)throw new ProjectApplicationError('CONFLICT','voice pre-submit original preparation');
    try{return await projectCommandTransaction(this.pool,'voice pre-submit original source and policy',async client=>{
      await this.readUsing(client,reference,signal);await assertVoiceCastingSource(client,key,record.preparation);signal.throwIfAborted();
      const times=await client.query<{observed_at:string;live:boolean}>(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS observed_at,COALESCE(status='running' AND owner IS NOT NULL AND lease_until>clock_timestamp(),false) AS live FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2`,[key.tenantId,voiceCastingTaskId(reference)]);signal.throwIfAborted();
      if(times.rows.length!==1||times.rows[0]!.live!==true)throw new ProjectApplicationError('CONFLICT','voice pre-submit live original task');
      // Dates in the original preparation are historical; a new paid effect uses the database's current UTC day.
      voiceCastingLaunchBudget(record,times.rows[0]!.observed_at);return true;
    });}catch(problem){if(problem instanceof ProjectApplicationError&&['SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','CONFLICT','SOURCE_POLICY_MISSING'].includes(problem.code))return false;throw problem;}
  }
}
