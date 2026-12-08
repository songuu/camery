import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {digest,freeze} from '@camery/methods';
import {ProjectBudgetKey,budgetData,BudgetLedgerError} from '../budget.js';
import type {BudgetAllocation,ProjectBudgetDefinition} from '../budget.js';
import {Id,Name} from '../registry.js';
import {decodeBudgetProject,decodeBudgetAllocation,budgetTaskFingerprint} from './budgets.js';

type Totals={steps:string;tokens:string;costMicros:string};
export interface BudgetReadSnapshot{definition:ProjectBudgetDefinition;held:Totals;settled:Totals;used:Totals;remaining:Totals;debt:Totals;allocations:{total:string;held:string;settled:string};lastEventId:string;eventCount:string}
const Query=z.strictObject({limit:z.number().int().min(1).max(50),state:z.enum(['held','settled']).optional(),agentId:Id.optional(),taskId:Name.optional(),afterAllocationId:Name.optional(),aggregateOnly:z.boolean().optional()});
export type BudgetAllocationReadQuery=z.infer<typeof Query>;
export interface BudgetReadItem{allocation:BudgetAllocation;task:{tenantId:string;taskId:string;workflow:string;version:number;status:'queued'|'running'|'waiting'|'reconciling'|'succeeded'|'failed'|'cancelled';attempts:number;fence:number}}
export interface BudgetReadRange{selection:{state:'held'|'settled'|null;agentId:string|null;taskId:string|null};allocations:{total:string;held:string;settled:string};held:Totals;settled:Totals;used:Totals}
export interface BudgetReadResult{snapshot:BudgetReadSnapshot;total:string;items:BudgetReadItem[];hasMore:boolean;range?:BudgetReadRange}
type ProjectRow=Parameters<typeof decodeBudgetProject>[0];
type AllocationRow=Parameters<typeof decodeBudgetAllocation>[0]&{durable_tenant_id:string;durable_task_id:string;workflow:string;version:number;input:unknown;max_attempts:number;enqueue_identity:string;status:string;attempts:number;fence:number};
const Task=z.strictObject({tenantId:Name,taskId:Name,workflow:Name,version:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),status:z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled']),attempts:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),fence:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
function integer(value:unknown):bigint{if(typeof value!=='string'||value.length>128||!/^(0|[1-9][0-9]*)$(?![\s\S])/.test(value))throw new BudgetLedgerError('BUDGET_DATA_CORRUPT');return BigInt(value);}
function amounts(row:Record<string,string>,prefix:string):Totals{return {steps:integer(row[`${prefix}_steps`]).toString(),tokens:integer(row[`${prefix}_tokens`]).toString(),costMicros:integer(row[`${prefix}_cost`]).toString()};}

/** Original budget tables only, in a read-only repeatable snapshot. No allocation, project lock, settlement or event writes. */
export class PostgresBudgetReadStore{
  constructor(private readonly pool:Pool){}
  private async transaction<T>(read:(client:PoolClient)=>Promise<T>):Promise<T>{
    let client:PoolClient;try{client=await this.pool.connect();}catch{throw new BudgetLedgerError('BUDGET_STORAGE_FAILED');}
    try{await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');const result=await read(client);await client.query('COMMIT');return freeze(result) as T;}
    catch(error){try{await client.query('ROLLBACK');}catch{throw new BudgetLedgerError('BUDGET_STORAGE_FAILED');}if(error instanceof BudgetLedgerError){if(error.code==='INVALID_BUDGET_INPUT')throw new BudgetLedgerError('BUDGET_DATA_CORRUPT');throw error;}throw new BudgetLedgerError('BUDGET_STORAGE_FAILED');}
    finally{client.release();}
  }
  async readProject(input:{tenantId:string;projectId:string},page?:BudgetAllocationReadQuery):Promise<BudgetReadResult>{
    const key=budgetData(ProjectBudgetKey,input),query=page===undefined?null:budgetData(Query,page);
    return this.transaction(async client=>{
      const project=await client.query<ProjectRow>('SELECT * FROM camery_agents.budget_projects WHERE tenant_id=$1 AND project_id=$2',[key.tenantId,key.projectId]);
      if(!project.rows[0])throw new BudgetLedgerError('PROJECT_BUDGET_NOT_FOUND');const definition=decodeBudgetProject(project.rows[0]);
      const aggregates=await client.query<Record<string,string>>(`SELECT pg_catalog.count(*)::text AS total,
        (pg_catalog.count(*) FILTER(WHERE state='held'))::text AS held_count,(pg_catalog.count(*) FILTER(WHERE state='settled'))::text AS settled_count,
        COALESCE(pg_catalog.sum(reserved_steps) FILTER(WHERE state='held'),0)::text AS held_steps,COALESCE(pg_catalog.sum(reserved_tokens) FILTER(WHERE state='held'),0)::text AS held_tokens,COALESCE(pg_catalog.sum(reserved_cost) FILTER(WHERE state='held'),0)::text AS held_cost,
        COALESCE(pg_catalog.sum(actual_steps) FILTER(WHERE state='settled'),0)::text AS settled_steps,COALESCE(pg_catalog.sum(actual_tokens) FILTER(WHERE state='settled'),0)::text AS settled_tokens,COALESCE(pg_catalog.sum(actual_cost) FILTER(WHERE state='settled'),0)::text AS settled_cost,
        (SELECT pg_catalog.max(event_id)::text FROM camery_agents.budget_events WHERE tenant_id=$1 AND project_id=$2) AS last_event,
        (SELECT pg_catalog.count(*)::text FROM camery_agents.budget_events WHERE tenant_id=$1 AND project_id=$2) AS event_count
        FROM camery_agents.budget_allocations WHERE tenant_id=$1 AND project_id=$2`,[key.tenantId,key.projectId]);
      const row=aggregates.rows[0];if(!row)throw new BudgetLedgerError('BUDGET_DATA_CORRUPT');
      const held=amounts(row,'held'),settled=amounts(row,'settled'),used:Totals={steps:'0',tokens:'0',costMicros:'0'},remaining:Totals={...used},debt:Totals={...used};
      for(const field of ['steps','tokens','costMicros'] as const){const total=integer(held[field])+integer(settled[field]),difference=BigInt(definition.limits[field])-total;used[field]=total.toString();remaining[field]=(difference>0n?difference:0n).toString();debt[field]=(difference<0n?-difference:0n).toString();}
      const allocations={total:integer(row['total']).toString(),held:integer(row['held_count']).toString(),settled:integer(row['settled_count']).toString()},lastEventId=integer(row['last_event']).toString(),eventCount=integer(row['event_count']).toString();
      if(lastEventId==='0'||eventCount==='0'||integer(allocations.total)!==integer(allocations.held)+integer(allocations.settled))throw new BudgetLedgerError('BUDGET_DATA_CORRUPT');
      const snapshot:BudgetReadSnapshot={definition,held,settled,used,remaining,debt,allocations,lastEventId,eventCount};
      if(!query)return {snapshot,total:allocations.total,items:[],hasMore:false};
      const parameters=[key.tenantId,key.projectId,query.state??null,query.agentId??null,query.taskId??null];
      // Aggregate before cursor/limit: a page subtotal cannot describe the selected ledger scope.
      const totals=await client.query<Record<string,string>>(`SELECT pg_catalog.count(*)::text AS total,
        (pg_catalog.count(*) FILTER(WHERE state='held'))::text AS held_count,(pg_catalog.count(*) FILTER(WHERE state='settled'))::text AS settled_count,
        COALESCE(pg_catalog.sum(reserved_steps) FILTER(WHERE state='held'),0)::text AS held_steps,COALESCE(pg_catalog.sum(reserved_tokens) FILTER(WHERE state='held'),0)::text AS held_tokens,COALESCE(pg_catalog.sum(reserved_cost) FILTER(WHERE state='held'),0)::text AS held_cost,
        COALESCE(pg_catalog.sum(actual_steps) FILTER(WHERE state='settled'),0)::text AS settled_steps,COALESCE(pg_catalog.sum(actual_tokens) FILTER(WHERE state='settled'),0)::text AS settled_tokens,COALESCE(pg_catalog.sum(actual_cost) FILTER(WHERE state='settled'),0)::text AS settled_cost
        FROM camery_agents.budget_allocations WHERE tenant_id=$1 AND project_id=$2 AND ($3::text IS NULL OR state=$3) AND ($4::text IS NULL OR agent->>'id'=$4) AND ($5::text IS NULL OR task_id=$5)`,parameters);
      const selectedTotals=totals.rows[0];if(!selectedTotals)throw new BudgetLedgerError('BUDGET_DATA_CORRUPT');
      const range:BudgetReadRange={selection:{state:query.state??null,agentId:query.agentId??null,taskId:query.taskId??null},allocations:{total:integer(selectedTotals['total']).toString(),held:integer(selectedTotals['held_count']).toString(),settled:integer(selectedTotals['settled_count']).toString()},held:amounts(selectedTotals,'held'),settled:amounts(selectedTotals,'settled'),used:{steps:'0',tokens:'0',costMicros:'0'}};
      if(integer(range.allocations.total)!==integer(range.allocations.held)+integer(range.allocations.settled))throw new BudgetLedgerError('BUDGET_DATA_CORRUPT');
      for(const field of ['steps','tokens','costMicros'] as const)range.used[field]=(integer(range.held[field])+integer(range.settled[field])).toString();
      if(query.aggregateOnly)return {snapshot,total:range.allocations.total,items:[],hasMore:false,range};
      const selected=await client.query<AllocationRow>(`SELECT a.*,t.tenant_id AS durable_tenant_id,t.task_id AS durable_task_id,t.workflow,t.version,t.input,t.max_attempts,t.status,t.attempts,t.fence,
        pg_catalog.to_char(t.enqueue_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS enqueue_identity
        FROM camery_agents.budget_allocations a JOIN camery_durable.tasks t ON t.tenant_id=a.tenant_id AND t.task_id=a.task_id
        WHERE a.tenant_id=$1 AND a.project_id=$2 AND ($3::text IS NULL OR a.state=$3) AND ($4::text IS NULL OR a.agent->>'id'=$4) AND ($5::text IS NULL OR a.task_id=$5)
        AND ($6::text IS NULL OR a.allocation_id COLLATE "C">$6 COLLATE "C") ORDER BY a.allocation_id COLLATE "C" LIMIT $7`,[...parameters,query.afterAllocationId??null,query.limit+1]);
      const items=selected.rows.slice(0,query.limit).map(value=>{
        const allocation=decodeBudgetAllocation(value,definition.currency),task=budgetData(Task,{tenantId:value.durable_tenant_id,taskId:value.durable_task_id,workflow:value.workflow,version:value.version,status:value.status,attempts:value.attempts,fence:value.fence});
        if(allocation.tenantId!==key.tenantId||allocation.projectId!==key.projectId||allocation.taskId!==task.taskId||allocation.tenantId!==task.tenantId||allocation.taskFingerprint!==budgetTaskFingerprint({tenant_id:task.tenantId,task_id:task.taskId,workflow:task.workflow,version:task.version,input:value.input,max_attempts:value.max_attempts,enqueue_identity:value.enqueue_identity,status:task.status}))throw new BudgetLedgerError('BUDGET_DATA_CORRUPT');
        if(allocation.confirmation&&digest({...key,taskId:allocation.taskId,allocationId:allocation.allocationId,...allocation.confirmation})!==value.settlement_digest)throw new BudgetLedgerError('BUDGET_DATA_CORRUPT');
        return {allocation,task};
      });
      return {snapshot,total:range.allocations.total,items,hasMore:selected.rows.length>items.length,range};
    });
  }
}
