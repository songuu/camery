import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {PostgresDurableStore,DurableError} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {BudgetLedgerError} from '@camery/agents';
import {VoiceCastingLaunchReceiptSchema,VOICE_CASTING_LAUNCH_BYTES,VOICE_CASTING_WORKFLOW,VOICE_CASTING_WORKFLOW_VERSION,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingRecordKeySchema,type VoiceCastingRecordKey} from './voice-casting-record.js';
import {readVoiceCastingPreparationInTransaction,assertVoiceCastingSource} from './voice-casting-store.js';
import {VoiceCastingLaunchRequestSchema,VOICE_CASTING_LAUNCH_RECORD_BYTES,captureVoiceCastingLaunch,createVoiceCastingLaunchRecord,voiceCastingLaunchBudget,voiceCastingBudgetOwner,voiceCastingTaskId,voiceCastingAllocationId,voiceLaunchDigest,originalVoiceCastingLaunch,type VoiceCastingLaunchRecord} from './voice-casting-launch-record.js';

type Row={tenant_id:string;project_key:string;preparation_id:string;launch_id:string;subject_id:string;ir_author_id:string;ir_tenant_id:string;ir_project_id:string;command_digest:string;task_id:string;allocation_id:string;record_digest:string;created_at:Date|string;record:unknown};
const columns='tenant_id,project_key,preparation_id,launch_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,command_digest,task_id,allocation_id,record_digest,created_at,record';
const Start=VoiceCastingLaunchRequestSchema.extend({createdAt:z.iso.datetime({precision:3})});
function decode(row:Row,key:VoiceCastingRecordKey):Readonly<VoiceCastingLaunchRecord>{
  if(row.subject_id!==key.subjectId||row.ir_author_id!==key.authorId||row.ir_tenant_id!==key.target.tenantId||row.ir_project_id!==key.target.projectId)throw new ProjectApplicationError('NOT_FOUND','voice launch original owner');
  const result=captureVoiceCastingLaunch(row.record,key),receipt=result.receipt,createdAt=row.created_at instanceof Date?row.created_at.toISOString():row.created_at;
  if(row.tenant_id!==key.tenantId||row.project_key!==key.projectKey||row.preparation_id!==key.preparationId||row.launch_id!==receipt.command.launchId||row.command_digest!==receipt.commandDigest||row.task_id!==receipt.task.id||row.allocation_id!==receipt.budget.allocationId||row.record_digest!==result.recordDigest||createdAt!==receipt.createdAt)throw new ProjectApplicationError('STORAGE_FAILED','voice launch stored columns');return result;
}
async function selected(client:Pick<PoolClient,'query'>,key:VoiceCastingRecordKey):Promise<Readonly<VoiceCastingLaunchRecord>|null>{
  const result=await client.query<Row>(`SELECT ${columns} FROM camery_voice_casting.launches WHERE tenant_id=$1 AND project_key=$2 AND preparation_id=$3`,[key.tenantId,key.projectKey,key.preparationId]);if(result.rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','duplicate voice launch');return result.rows[0]?decode(result.rows[0],key):null;
}
export async function readVoiceCastingLaunchInTransaction(client:PoolClient,input:VoiceCastingRecordKey){const key=captureProjectCommand(VoiceCastingRecordKeySchema,input,'voice transaction launch key',4096);return selected(client,key);}

/** One committed unit: original launch + original durable task + original project reservation. No media/model I/O. */
export class PostgresVoiceCastingLaunchStore{
  private readonly tenantId:string;private readonly tasks:PostgresDurableStore;private readonly budgets:PostgresBudgetLedger;
  constructor(private readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(VoiceCastingRecordKeySchema.shape.tenantId,tenantId,'voice launch installed tenant',1024);this.tasks=new PostgresDurableStore(pool);this.budgets=new PostgresBudgetLedger(pool);}
  private key(input:VoiceCastingRecordKey){const key=captureProjectCommand(VoiceCastingRecordKeySchema,input,'voice launch original key',4096);if(key.tenantId!==this.tenantId)throw new ProjectApplicationError('NOT_FOUND','voice launch installed tenant');return key;}
  async find(input:VoiceCastingRecordKey):Promise<Readonly<VoiceCastingLaunchRecord>|null>{
    const key=this.key(input);try{return await selected(this.pool,key);}catch(problem){if(problem instanceof ProjectApplicationError)throw problem;throw new ProjectApplicationError('STORAGE_FAILED','voice launch original read');}
  }
  async start(input:z.infer<typeof Start>):Promise<Readonly<VoiceCastingLaunchRecord>>{
    const request=captureProjectCommand(Start,input,'voice launch original request',VOICE_CASTING_LAUNCH_BYTES),key=this.key(request.key),command=request.command;
    if(command.preparationId!==key.preparationId)throw new ProjectApplicationError('INVALID_INPUT','voice launch preparation identity');
    return projectCommandTransaction(this.pool,'voice atomic launch',async client=>{
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['camery_voice_casting:'+voiceLaunchDigest({tenantId:key.tenantId,projectKey:key.projectKey})]);
      const previous=await selected(client,key);if(previous){if(previous.receipt.commandDigest!==voiceLaunchDigest(command))throw new ProjectApplicationError('CONFLICT','voice original launch command changed');return previous;}
      const record=await readVoiceCastingPreparationInTransaction(client,key);if(!record)throw new ProjectApplicationError('NOT_FOUND','voice saved preparation at launch');const plan=record.preparation;
      if(command.expectedRecordDigest!==record.recordDigest||command.expectedPreparationDigest!==plan.digest)throw new ProjectApplicationError('CONFLICT','voice original preparation changed');
      if(command.launchId===key.preparationId||plan.candidates.some(candidate=>candidate.id===command.launchId))throw new ProjectApplicationError('CONFLICT','voice launch identity collision');
      await assertVoiceCastingSource(client,key,plan);
      const time=await client.query<{observed_at:string}>('SELECT to_char(clock_timestamp() AT TIME ZONE \'UTC\',\'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') AS observed_at');
      if(time.rows.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','voice launch database time');
      const sourceCheckedAt=captureProjectCommand(z.iso.datetime({precision:3}),time.rows[0]!.observed_at,'voice launch actual UTC date',1024),budget=voiceCastingLaunchBudget(record,sourceCheckedAt),owner=voiceCastingBudgetOwner(budget);
      await client.query('INSERT INTO camery_voice_casting.identities(tenant_id,project_key,identity_id,preparation_id,role,candidate_index) VALUES($1,$2,$3,$4,\'launch\',NULL)',[key.tenantId,key.projectKey,command.launchId,key.preparationId]);
      const reference:VoiceCastingTaskReference={contractVersion:1,tenantId:key.tenantId,projectKey:key.projectKey,subjectId:key.subjectId,authorId:key.authorId,nativeTenantId:key.target.tenantId,nativeProjectId:key.target.projectId,launchId:command.launchId,preparationId:key.preparationId,recordDigest:record.recordDigest,preparationDigest:plan.digest},taskId=voiceCastingTaskId(key),allocationId=voiceCastingAllocationId(reference);
      try{
        const task=await this.tasks.enqueueInTransaction(client,{tenantId:key.tenantId,taskId,workflow:VOICE_CASTING_WORKFLOW,version:VOICE_CASTING_WORKFLOW_VERSION,input:reference,maxAttempts:1,availableAt:new Date(request.createdAt)});
        if(task.status!=='queued'||task.attempts!==0||task.fence!==0||voiceLaunchDigest(task.input)!==voiceLaunchDigest(reference))throw new ProjectApplicationError('CONFLICT','voice original task already has execution history');
        const allocation=await this.budgets.allocateInTransaction(client,{tenantId:key.tenantId,projectId:key.projectKey,taskId,allocationId,agent:owner.agent,budget});if(allocation.state!=='held')throw new ProjectApplicationError('CONFLICT','voice original allocation already settled');
        const body={contractVersion:1 as const,tenantId:key.tenantId,projectKey:key.projectKey,subjectId:key.subjectId,authorId:key.authorId,command,commandDigest:voiceLaunchDigest(command),createdAt:request.createdAt,sourceCheckedAt,reference,
          task:{id:taskId,workflow:VOICE_CASTING_WORKFLOW,version:VOICE_CASTING_WORKFLOW_VERSION,maxAttempts:1 as const,initialStatus:'queued' as const,currentStatus:'not_loaded' as const},
          budget:{allocationId,agent:owner.agent,currency:budget.currency,reservedMicros:String(budget.maxCostMicros),maxSteps:budget.maxSteps,maxTokens:0 as const,stateAtLaunch:'held' as const,currentState:'not_loaded' as const},queueAcceptance:'committed' as const,executionStateAtLaunch:'not_started' as const,mediaStateAtLaunch:'not_generated' as const,sourceStatus:'historical_launch' as const,authorizationProof:'declaration_only' as const};
        const receipt=captureProjectCommand(VoiceCastingLaunchReceiptSchema,{...body,digest:projectCommandDigest(body,VOICE_CASTING_LAUNCH_BYTES)},'voice actual launch acknowledgement',VOICE_CASTING_LAUNCH_BYTES);originalVoiceCastingLaunch(receipt,record);
        const saved=createVoiceCastingLaunchRecord({receipt,allocation,agentDefinition:owner.definition});
        await client.query('INSERT INTO camery_voice_casting.launches(tenant_id,project_key,preparation_id,launch_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,command_digest,task_id,allocation_id,record_digest,created_at,record) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)',[key.tenantId,key.projectKey,key.preparationId,command.launchId,key.subjectId,key.authorId,key.target.tenantId,key.target.projectId,receipt.commandDigest,taskId,allocationId,saved.recordDigest,request.createdAt,projectCommandJson(saved,VOICE_CASTING_LAUNCH_RECORD_BYTES)]);
        const actual=await selected(client,key);if(!actual||actual.recordDigest!==saved.recordDigest)throw new ProjectApplicationError('STORAGE_FAILED','voice launch actual persisted acknowledgement');return actual;
      }catch(problem){
        if(problem instanceof BudgetLedgerError)throw new ProjectApplicationError(problem.code==='PROJECT_BUDGET_NOT_FOUND'?'SOURCE_POLICY_MISSING':['PROJECT_BUDGET_LIMIT','CURRENCY_MISMATCH','ALLOCATION_CONFLICT','ALLOCATION_TOO_LATE','TASK_NOT_ALLOCATABLE'].includes(problem.code)?'CONFLICT':'STORAGE_FAILED','voice shared budget '+problem.code);
        if(problem instanceof DurableError)throw new ProjectApplicationError(problem.code==='TASK_CONFLICT'?'CONFLICT':'STORAGE_FAILED','voice durable enqueue '+problem.code);throw problem;
      }
    });
  }
}
