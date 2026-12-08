import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {PostgresDurableStore,DurableError} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {BudgetLedgerError} from '@camery/agents';
import {AnchorCastingLaunchReceiptSchema,ANCHOR_CASTING_LAUNCH_BYTES,ANCHOR_CASTING_WORKFLOW,ANCHOR_CASTING_WORKFLOW_VERSION,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand,projectCommandDigest,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CastingRecordKeySchema,type CastingRecordKey} from './casting-record.js';
import {readCastingPreparationInTransaction,assertCastingSource} from './casting-store.js';
import {CastingLaunchRequestSchema,CASTING_LAUNCH_RECORD_BYTES,captureCastingLaunch,createCastingLaunchRecord,castingLaunchBudget,castingBudgetOwner,castingTaskId,castingAllocationId,launchDigest,originalCastingLaunch,type CastingLaunchRecord} from './casting-launch-record.js';

type Row={tenant_id:string;project_key:string;preparation_id:string;launch_id:string;subject_id:string;ir_author_id:string;ir_tenant_id:string;ir_project_id:string;command_digest:string;task_id:string;allocation_id:string;record_digest:string;created_at:Date|string;record:unknown};
const columns='tenant_id,project_key,preparation_id,launch_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,command_digest,task_id,allocation_id,record_digest,created_at,record';
const Start=CastingLaunchRequestSchema.extend({createdAt:z.iso.datetime({precision:3})});
function decode(row:Row,key:CastingRecordKey):Readonly<CastingLaunchRecord>{
  if(row.subject_id!==key.subjectId||row.ir_author_id!==key.authorId||row.ir_tenant_id!==key.target.tenantId||row.ir_project_id!==key.target.projectId)throw new ProjectApplicationError('NOT_FOUND','anchor casting launch owner');
  const result=captureCastingLaunch(row.record,key),r=result.receipt;
  const createdAt=row.created_at instanceof Date?row.created_at.toISOString():row.created_at;
  if(row.tenant_id!==key.tenantId||row.project_key!==key.projectKey||row.preparation_id!==key.preparationId||row.launch_id!==r.command.launchId||row.command_digest!==r.commandDigest||row.task_id!==r.task.id||row.allocation_id!==r.budget.allocationId||row.record_digest!==result.recordDigest||createdAt!==r.createdAt)throw new ProjectApplicationError('STORAGE_FAILED','anchor casting launch stored columns');return result;
}
async function selected(client:Pick<PoolClient,'query'>,key:CastingRecordKey):Promise<Readonly<CastingLaunchRecord>|null>{
  const result=await client.query<Row>(`SELECT ${columns} FROM camery_anchor_casting.launches WHERE tenant_id=$1 AND project_key=$2 AND preparation_id=$3`,[key.tenantId,key.projectKey,key.preparationId]);if(result.rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','anchor casting duplicate launch');return result.rows[0]?decode(result.rows[0],key):null;
}
/** One committed unit: original launch + durable task + shared project reservation. No model/media I/O. */
export async function readCastingLaunchInTransaction(client:PoolClient,input:CastingRecordKey):Promise<Readonly<CastingLaunchRecord>|null>{
  const key=captureProjectCommand(CastingRecordKeySchema,input,'anchor casting transaction launch key',4096);return selected(client,key);
}

export class PostgresAnchorCastingLaunchStore{
  private readonly tasks:PostgresDurableStore;
  private readonly budgets:PostgresBudgetLedger;
  constructor(private readonly pool:Pool){this.tasks=new PostgresDurableStore(pool);this.budgets=new PostgresBudgetLedger(pool);}
  async find(input:CastingRecordKey):Promise<Readonly<CastingLaunchRecord>|null>{
    const key=captureProjectCommand(CastingRecordKeySchema,input,'anchor casting launch original key',4096);
    try{return await selected(this.pool,key);}catch(error){if(error instanceof ProjectApplicationError)throw error;throw new ProjectApplicationError('STORAGE_FAILED','anchor casting launch read');}
  }
  async start(input:z.infer<typeof Start>):Promise<Readonly<CastingLaunchRecord>>{
    const request=captureProjectCommand(Start,input,'anchor casting launch request',ANCHOR_CASTING_LAUNCH_BYTES),{key,command}=request;
    if(command.preparationId!==key.preparationId)throw new ProjectApplicationError('INVALID_INPUT','anchor casting launch preparation identity');
    return projectCommandTransaction(this.pool,'anchor casting atomic launch',async client=>{
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['camery_anchor_casting:'+launchDigest({tenantId:key.tenantId,projectKey:key.projectKey})]);
      const original=await selected(client,key);
      if(original){if(original.receipt.commandDigest!==launchDigest(command))throw new ProjectApplicationError('CONFLICT','anchor casting original launch command');return original;}
      const record=await readCastingPreparationInTransaction(client,key);if(!record)throw new ProjectApplicationError('NOT_FOUND','anchor casting saved preparation at launch');
      const p=record.preparation;
      if(command.expectedRecordDigest!==record.recordDigest||command.expectedPreparationDigest!==p.digest)throw new ProjectApplicationError('CONFLICT','anchor casting original preparation changed');
      if(command.launchId===command.preparationId||p.candidates.some(candidate=>candidate.id===command.launchId))throw new ProjectApplicationError('CONFLICT','anchor casting launch identity collision');
      const budget=castingLaunchBudget(record),owner=castingBudgetOwner(budget);
      await assertCastingSource(client,key,p.source);
      const reference:AnchorCastingTaskReference={contractVersion:1,tenantId:key.tenantId,projectKey:key.projectKey,subjectId:key.subjectId,authorId:key.authorId,nativeTenantId:key.target.tenantId,nativeProjectId:key.target.projectId,launchId:command.launchId,preparationId:key.preparationId,recordDigest:record.recordDigest,preparationDigest:p.digest};
      const taskId=castingTaskId(key),allocationId=castingAllocationId(reference);
      try{
        const task=await this.tasks.enqueueInTransaction(client,{tenantId:key.tenantId,taskId,workflow:ANCHOR_CASTING_WORKFLOW,version:ANCHOR_CASTING_WORKFLOW_VERSION,input:reference,maxAttempts:1,availableAt:new Date(request.createdAt)});
        if(task.status!=='queued'||task.attempts!==0||task.fence!==0||launchDigest(task.input)!==launchDigest(reference))throw new ProjectApplicationError('CONFLICT','anchor casting task already has execution history');
        const allocation=await this.budgets.allocateInTransaction(client,{tenantId:key.tenantId,projectId:key.projectKey,taskId,allocationId,agent:owner.agent,budget});
        if(allocation.state!=='held')throw new ProjectApplicationError('CONFLICT','anchor casting allocation already settled');
        const receiptBody={contractVersion:1 as const,tenantId:key.tenantId,projectKey:key.projectKey,subjectId:key.subjectId,authorId:key.authorId,command,commandDigest:launchDigest(command),createdAt:request.createdAt,reference,
          task:{id:taskId,workflow:ANCHOR_CASTING_WORKFLOW,version:ANCHOR_CASTING_WORKFLOW_VERSION,maxAttempts:1 as const,initialStatus:'queued' as const,currentStatus:'not_loaded' as const},
          budget:{allocationId,agent:owner.agent,currency:budget.currency,reservedMicros:String(budget.maxCostMicros),maxSteps:budget.maxSteps,maxTokens:0 as const,stateAtLaunch:'held' as const,currentState:'not_loaded' as const},queueAcceptance:'committed' as const,executionStateAtLaunch:'not_started' as const,mediaStateAtLaunch:'not_generated' as const,sourceStatus:'historical_launch' as const};
        const receipt=captureProjectCommand(AnchorCastingLaunchReceiptSchema,{...receiptBody,digest:projectCommandDigest(receiptBody,ANCHOR_CASTING_LAUNCH_BYTES)},'anchor casting actual launch receipt',ANCHOR_CASTING_LAUNCH_BYTES);
        originalCastingLaunch(receipt,record);
        const saved=createCastingLaunchRecord({receipt,allocation,agentDefinition:owner.definition});
        await client.query('INSERT INTO camery_anchor_casting.launches(tenant_id,project_key,preparation_id,launch_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,command_digest,task_id,allocation_id,record_digest,created_at,record) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)',[key.tenantId,key.projectKey,key.preparationId,command.launchId,key.subjectId,key.authorId,key.target.tenantId,key.target.projectId,receipt.commandDigest,taskId,allocationId,saved.recordDigest,request.createdAt,projectCommandJson(saved,CASTING_LAUNCH_RECORD_BYTES)]);
        const actual=await selected(client,key);if(!actual||actual.recordDigest!==saved.recordDigest)throw new ProjectApplicationError('STORAGE_FAILED','anchor casting launch acknowledgement persistence');return actual;
      }catch(error){
        if(error instanceof BudgetLedgerError)throw new ProjectApplicationError(error.code==='PROJECT_BUDGET_NOT_FOUND'?'SOURCE_POLICY_MISSING':['PROJECT_BUDGET_LIMIT','CURRENCY_MISMATCH','ALLOCATION_CONFLICT','ALLOCATION_TOO_LATE','TASK_NOT_ALLOCATABLE'].includes(error.code)?'CONFLICT':'STORAGE_FAILED','anchor casting shared budget '+error.code);
        if(error instanceof DurableError)throw new ProjectApplicationError(error.code==='TASK_CONFLICT'?'CONFLICT':'STORAGE_FAILED','anchor casting durable enqueue '+error.code);throw error;
      }
    });
  }
}
