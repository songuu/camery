import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {Allocation,AllocationRequest} from '@camery/agents';
import {decodeBudgetProject,decodeBudgetAllocation,budgetTaskFingerprint} from '@camery/agents/node';
import {stepIdempotencyKey} from '@camery/durable';
import {Id,Hash} from '@camery/script/contracts';
import {screenplayExecution,screenplayGenerationTaskId,SCREENPLAY_GENERATION_WORKFLOW,SCREENPLAY_GENERATION_WORKFLOW_VERSION} from '@camery/script/screenplay/node';
import {snapshotJson} from '@camery/methods/json';
import {freeze,digest} from '@camery/methods';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {projectCommandDigest} from './projects/project-command-data.js';

const BYTES=67_108_864,ROW_LIMIT=131072;
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),name=z.string().min(1).max(200),instant=z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const Input=z.strictObject({tenantId:Id,projectId:Id,runId:Id,runDigest:Hash,createdAt:z.iso.datetime({precision:3}),execution:z.unknown()});
const ScreenplayGenerationTaskReferenceSchema=z.strictObject({projectId:Id,runId:Id,runDigest:Hash});
const Task=z.strictObject({tenantId:Id,taskId:Id,workflow:z.literal(SCREENPLAY_GENERATION_WORKFLOW),version:z.literal(SCREENPLAY_GENERATION_WORKFLOW_VERSION),input:ScreenplayGenerationTaskReferenceSchema,output:z.unknown(),error:z.string().nullable(),status:z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled']),attempts:count,fence:count,maxAttempts:z.literal(3),failureCount:count,owner:name.nullable(),leaseUntil:instant.nullable(),availableAt:instant.nullable(),enqueueAt:instant,createdAt:instant,updatedAt:instant});
const Step=z.strictObject({key:name,position:count,kind:z.enum(['replayable','external','gate','timer']),status:z.enum(['running','waiting','completed','failed','unknown']),input:z.unknown(),output:z.unknown(),error:z.string().nullable(),fingerprint:Hash,idempotencyKey:name,dueAt:instant.nullable()});
const Event=z.strictObject({id:z.string().regex(/^[1-9][0-9]*$/).max(128),action:name,detail:z.unknown(),at:instant});
const BudgetEvent=Event.extend({allocationId:name});
type ProjectRow=Parameters<typeof decodeBudgetProject>[0];
type AllocationRow=Parameters<typeof decodeBudgetAllocation>[0];
export interface ScreenplayTaskReadInput{tenantId:string;projectId:string;runId:string;runDigest:string;createdAt:string;execution:ReturnType<typeof screenplayExecution>}
export interface ScreenplayTaskReadSnapshot{observedAt:string;task:z.infer<typeof Task>|null;steps:Array<z.infer<typeof Step>>;events:Array<z.infer<typeof Event>>;budget:{definition:ReturnType<typeof decodeBudgetProject>|null;allocation:ReturnType<typeof decodeBudgetAllocation>|null;events:Array<z.infer<typeof BudgetEvent>>}}
function fail(detail:string,limit=false):never{throw new ProjectApplicationError(limit?'INPUT_LIMIT':'STORAGE_FAILED','screenplay task snapshot '+detail);}
const same=(left:unknown,right:unknown)=>projectCommandDigest(left,BYTES,'screenplay task binding')===projectCommandDigest(right,BYTES,'screenplay task binding');
const timestamp=(field:string)=>`pg_catalog.to_char(${field} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
function one<T>(rows:T[]):T|null{if(rows.length>1)fail('row cardinality');return rows[0]??null;}
function scalar(value:unknown):bigint{if(typeof value!=='string'||value.length>128||!/^(0|[1-9][0-9]*)$/.test(value))fail('capacity metadata');return BigInt(value);}
function eventsOrdered(values:Array<z.infer<typeof Event>>){let previous=0n;for(const value of values){const next=BigInt(value.id);if(next<=previous)fail('event ordering');previous=next;}}

/** One original task and allocation in a read-only repeatable snapshot. Never enqueue, reconcile or settle. */
export class PostgresScreenplayTaskReadStore{
  constructor(private readonly pool:Pool){}
  private async transaction<T>(read:(client:PoolClient)=>Promise<T>):Promise<T>{
    let client:PoolClient;try{client=await this.pool.connect();}catch{return fail('connection');}
    let broken=false,destroy=false,listening=false;const onError=()=>{broken=true;destroy=true;},healthy=()=>{if(broken)fail('connection');};
    try{client.on('error',onError);listening=true;await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await client.query('SET LOCAL search_path=pg_catalog');healthy();const result=await read(client);healthy();await client.query('COMMIT');healthy();return freeze(result) as T;}
    catch(error){if(!listening)destroy=true;try{await client.query('ROLLBACK');}catch{destroy=true;return fail('rollback');}if(error instanceof ProjectApplicationError)throw error;return fail('storage');}
    finally{let failed=false;try{if(listening)client.off('error',onError);}catch{destroy=true;failed=true;}try{client.release(destroy||broken);}catch{failed=true;}if(failed)fail('release');}
  }
  async read(input:ScreenplayTaskReadInput):Promise<ScreenplayTaskReadSnapshot>{
    const raw=Input.parse(snapshotJson(input,32768)),execution=screenplayExecution(raw.execution),key={tenantId:raw.tenantId,projectId:raw.projectId,runId:raw.runId},taskKey={tenantId:raw.tenantId,taskId:screenplayGenerationTaskId(key)},allocationId='screenplay-'+digest({task:taskKey,runDigest:raw.runDigest});
    if(new Date(raw.createdAt).toISOString()!==raw.createdAt)fail('run creation time');
    return this.transaction(async client=>{
      // Refuse large originals before fetching JSONB task/journal bodies into the application process.
      const capacities=await client.query<{rows:string;bytes:string}>(`SELECT pg_catalog.count(*)::text AS rows,COALESCE(pg_catalog.sum(size),0)::text AS bytes FROM (
        SELECT pg_catalog.octet_length(pg_catalog.row_to_json(t)::text) AS size FROM camery_durable.tasks t WHERE tenant_id=$1 AND task_id=$2
        UNION ALL SELECT pg_catalog.octet_length(pg_catalog.row_to_json(s)::text) FROM camery_durable.steps s WHERE tenant_id=$1 AND task_id=$2
        UNION ALL SELECT pg_catalog.octet_length(pg_catalog.row_to_json(e)::text) FROM camery_durable.events e WHERE tenant_id=$1 AND task_id=$2
        UNION ALL SELECT pg_catalog.octet_length(pg_catalog.row_to_json(p)::text) FROM camery_agents.budget_projects p WHERE tenant_id=$1 AND project_id=$3
        UNION ALL SELECT pg_catalog.octet_length(pg_catalog.row_to_json(a)::text) FROM camery_agents.budget_allocations a WHERE tenant_id=$1 AND task_id=$2
        UNION ALL SELECT pg_catalog.octet_length(pg_catalog.row_to_json(b)::text) FROM camery_agents.budget_events b WHERE tenant_id=$1 AND project_id=$3 AND allocation_id=$4
      ) originals`,[taskKey.tenantId,taskKey.taskId,key.projectId,allocationId]);
      const capacity=one(capacities.rows);if(!capacity)fail('capacity');if(scalar(capacity.rows)>BigInt(ROW_LIMIT)||scalar(capacity.bytes)>BigInt(BYTES))fail('complete original capacity',true);
      const observed=await client.query<{at:string}>(`SELECT pg_catalog.to_char(pg_catalog.transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at`),observedAt=one(observed.rows)?.at;if(!observedAt||new Date(observedAt).toISOString()!==observedAt)fail('observation time');
      const tasks=await client.query(`SELECT tenant_id AS "tenantId",task_id AS "taskId",workflow,version,input,output,error,status,attempts,fence,max_attempts AS "maxAttempts",failure_count AS "failureCount",owner,${timestamp('lease_until')} AS "leaseUntil",${timestamp('available_at')} AS "availableAt",${timestamp('enqueue_at')} AS "enqueueAt",${timestamp('created_at')} AS "createdAt",${timestamp('updated_at')} AS "updatedAt" FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2`,[taskKey.tenantId,taskKey.taskId]);
      const original=one(tasks.rows),task=original===null?null:Task.parse(original);
      if(task&&(task.tenantId!==taskKey.tenantId||task.taskId!==taskKey.taskId||!same(task.input,{projectId:key.projectId,runId:key.runId,runDigest:raw.runDigest})||task.enqueueAt!==raw.createdAt.replace(/Z$/, '000Z')||(task.status==='running')!==(task.owner!==null&&task.leaseUntil!==null)||(task.owner===null)!==(task.leaseUntil===null)))fail('original task binding');
      const stepRows=await client.query(`SELECT step_key AS key,position,kind,status,input,output,error,fingerprint,idempotency_key AS "idempotencyKey",${timestamp('due_at')} AS "dueAt" FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 ORDER BY position`,[taskKey.tenantId,taskKey.taskId]);
      const steps=stepRows.rows.map(value=>Step.parse(value));let previous=-1;for(const step of steps){if(step.position<=previous||(step.kind==='timer')!==(step.dueAt!==null)||step.fingerprint!==projectCommandDigest({kind:step.kind,input:step.input},1_048_576,'durable step fingerprint')||step.idempotencyKey!==stepIdempotencyKey(taskKey,step.key))fail('original step binding');previous=step.position;}
      const eventRows=await client.query(`SELECT event_id::text AS id,action,detail,${timestamp('created_at')} AS at FROM camery_durable.events WHERE tenant_id=$1 AND task_id=$2 ORDER BY event_id`,[taskKey.tenantId,taskKey.taskId]),events=eventRows.rows.map(value=>Event.parse(value));eventsOrdered(events);
      const projects=await client.query<ProjectRow>('SELECT * FROM camery_agents.budget_projects WHERE tenant_id=$1 AND project_id=$2',[key.tenantId,key.projectId]),project=one(projects.rows),definition=project===null?null:decodeBudgetProject(project);
      if(definition&&(definition.tenantId!==key.tenantId||definition.projectId!==key.projectId))fail('project budget scope');
      const allocations=await client.query<AllocationRow>('SELECT * FROM camery_agents.budget_allocations WHERE tenant_id=$1 AND task_id=$2',[taskKey.tenantId,taskKey.taskId]),allocationRow=one(allocations.rows);
      if(allocationRow&&(!definition||!task))fail('allocation parent');const allocation=allocationRow&&definition?decodeBudgetAllocation(allocationRow,definition.currency):null;
      if(allocation&&task){
        if(allocation.tenantId!==key.tenantId||allocation.projectId!==key.projectId||allocation.taskId!==task.taskId||allocation.allocationId!==allocationId||allocation.agent.id!=='screenplay-writer'||allocation.agent.version!=='1.0.0'||!same(allocation.budget,{maxSteps:1,maxTokens:execution.reservation.tokens,maxCostMicros:execution.reservation.costMicros,currency:execution.currency})||allocation.taskFingerprint!==budgetTaskFingerprint({tenant_id:task.tenantId,task_id:task.taskId,workflow:task.workflow,version:task.version,input:task.input,max_attempts:task.maxAttempts,enqueue_identity:task.enqueueAt.slice(0,-1),status:task.status}))fail('original allocation binding');
        if(allocation.confirmation&&projectCommandDigest({tenantId:key.tenantId,projectId:key.projectId,taskId:task.taskId,allocationId,...allocation.confirmation},2_097_152)!==allocationRow!.settlement_digest)fail('settlement digest');
      }
      const budgetRows=await client.query(`SELECT event_id::text AS id,allocation_id AS "allocationId",action,detail,${timestamp('created_at')} AS at FROM camery_agents.budget_events WHERE tenant_id=$1 AND project_id=$2 AND allocation_id=$3 ORDER BY event_id`,[key.tenantId,key.projectId,allocationId]),budgetEvents=budgetRows.rows.map(value=>BudgetEvent.parse(value));eventsOrdered(budgetEvents);
      const journal=steps.find(step=>step.key==='budget.allocate');
      if(journal){
        const request=AllocationRequest.parse(journal.input);if(journal.kind!=='replayable'||request.tenantId!==key.tenantId||request.projectId!==key.projectId||request.taskId!==taskKey.taskId||request.allocationId!==allocationId||request.agent.id!=='screenplay-writer'||request.agent.version!=='1.0.0'||!same(request.budget,{maxSteps:1,maxTokens:execution.reservation.tokens,maxCostMicros:execution.reservation.costMicros,currency:execution.currency}))fail('allocation journal request');
        if(allocation&&!same(request,{tenantId:allocation.tenantId,projectId:allocation.projectId,taskId:allocation.taskId,allocationId:allocation.allocationId,agent:allocation.agent,budget:allocation.budget}))fail('allocation journal binding');
        if(journal.status==='completed'){if(!allocation)fail('completed allocation missing');const held=Allocation.parse(journal.output);if(!same(held,{...allocation,state:'held',confirmation:null}))fail('allocation journal output');}
      }else if(allocation)fail('allocation journal missing');
      if(allocation){
        const allocated=budgetEvents.filter(event=>event.action==='allocated'),settled=budgetEvents.filter(event=>event.action==='settled'),request={tenantId:allocation.tenantId,projectId:allocation.projectId,taskId:allocation.taskId,allocationId:allocation.allocationId,agent:allocation.agent,budget:allocation.budget};
        if(budgetEvents.some(event=>event.allocationId!==allocationId)||allocated.length!==1||!same(allocated[0]!.detail,request)||settled.length!==(allocation.confirmation?1:0)||budgetEvents.length!==allocated.length+settled.length)fail('allocation event history');
        if(allocation.confirmation&&!same(settled[0]!.detail,{tenantId:key.tenantId,projectId:key.projectId,taskId:allocation.taskId,allocationId,...allocation.confirmation}))fail('settlement event history');
      }else if(budgetEvents.length)fail('unbound budget events');
      if(!task&&(steps.length||events.length||allocation))fail('missing task history');
      try{return snapshotJson({observedAt,task,steps,events,budget:{definition,allocation,events:budgetEvents}},BYTES,ROW_LIMIT);}catch{fail('complete snapshot capacity',true);}
    });
  }
}
