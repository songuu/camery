import {z} from 'zod';
import {authorize,parseIdentity} from '@camery/access';
import type {PostgresBudgetReadStore} from '@camery/agents/node';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {CrewBudgetHeaderSchema,CrewBudgetPageQuerySchema,CrewBudgetPageSchema,CrewBudgetRangeQuerySchema,CrewBudgetRangeSchema,crewBudgetRangeFitsSnapshot} from '@camery/ir/crew-budget';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

export interface CrewBudgetOptions{readonly tenantId:string;readonly reads:Pick<PostgresBudgetReadStore,'readProject'>}
interface Context{subject:unknown;projectId:string}
const position=z.strictObject({allocationId:z.string().min(1).max(200)});
export class CrewBudgetApplication{
  constructor(private readonly tenantId:string,private readonly options?:CrewBudgetOptions){if(options&&options.tenantId!==tenantId)throw new Error('Crew budget tenant mismatch');}
  private scope(input:Context){const subject=parseIdentity(input.subject),projectId=captureProjectCommand(IntakeIdSchema,input.projectId,'crew budget project',1024);authorize(subject,this.tenantId,projectId,'project:read');return {key:{tenantId:this.tenantId,projectId},subject};}
  capabilities(input:Context){const scope=this.scope(input);return {contractVersion:1 as const,projectKey:scope.key.projectId,enabled:!!this.options,readOnly:true as const};}
  private store(){if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','crew budget reader unavailable');return this.options.reads;}
  private project(scope:ReturnType<CrewBudgetApplication['scope']>,result:Awaited<ReturnType<PostgresBudgetReadStore['readProject']>>){
    const {snapshot}=result;if(snapshot.definition.tenantId!==scope.key.tenantId||snapshot.definition.projectId!==scope.key.projectId)throw new ProjectApplicationError('STORAGE_FAILED','crew budget scope');
    const digest=projectCommandDigest(snapshot,32768,'crew budget snapshot');
    return {contractVersion:1 as const,tenantId:scope.key.tenantId,projectKey:scope.key.projectId,subjectId:scope.subject.userId,budgetDigest:digest};
  }
  async header(input:Context){
    const scope=this.scope(input),result=await this.store().readProject(scope.key),snapshot=result.snapshot;
    return captureProjectCommand(CrewBudgetHeaderSchema,{...this.project(scope,result),currency:snapshot.definition.currency,limits:snapshot.definition.limits,held:snapshot.held,settled:snapshot.settled,used:snapshot.used,remaining:snapshot.remaining,debt:snapshot.debt,allocations:snapshot.allocations,lastEventId:snapshot.lastEventId,eventCount:snapshot.eventCount,sourceStatus:'budget_ledger_snapshot',taskUsage:'not_loaded',paymentStatus:'not_loaded'},'crew budget header',983040);
  }
  async range(input:Context&{command:unknown}){
    const scope=this.scope(input),query=captureProjectCommand(CrewBudgetRangeQuerySchema,input.command,'crew budget range',32768);
    const result=await this.store().readProject(scope.key,{limit:1,aggregateOnly:true,...(query.state!==undefined?{state:query.state}:{}),...(query.agentId!==undefined?{agentId:query.agentId}:{}),...(query.taskId!==undefined?{taskId:query.taskId}:{})}),body=this.project(scope,result);
    if(body.budgetDigest!==query.expectedBudgetDigest)throw new ProjectApplicationError('CONFLICT','crew budget event window changed');
    const range=result.range;if(!range)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','crew budget full range reader unavailable');
    if(range.selection.state!==(query.state??null)||range.selection.agentId!==(query.agentId??null)||range.selection.taskId!==(query.taskId??null)||range.allocations.total!==result.total)throw new ProjectApplicationError('STORAGE_FAILED','crew budget range binding');
    const value=captureProjectCommand(CrewBudgetRangeSchema,{...body,currency:result.snapshot.definition.currency,filters:range.selection,allocations:range.allocations,held:range.held,settled:range.settled,used:range.used,sourceStatus:'budget_ledger_range_snapshot',coverage:'all_matching_allocations',taskUsage:'not_loaded',paymentStatus:'not_loaded'},'crew budget range response',32768);
    if(!crewBudgetRangeFitsSnapshot(value,{...result.snapshot,budgetDigest:body.budgetDigest,currency:result.snapshot.definition.currency}))throw new ProjectApplicationError('STORAGE_FAILED','crew budget range exceeds original snapshot');
    return value;
  }
  async page(input:Context&{command:unknown}){
    const scope=this.scope(input),query=captureProjectCommand(CrewBudgetPageQuerySchema,input.command,'crew budget page',32768),binding={kind:'crew-budget-allocations',...scope.key,subjectId:scope.subject.userId,sessionId:scope.subject.sessionId,budgetDigest:query.expectedBudgetDigest,state:query.state??null,agentId:query.agentId??null,...(query.taskId===undefined?{}:{taskId:query.taskId})},after=query.cursor?decodeReadCursor(binding,query.cursor,position).allocationId:undefined;
    const result=await this.store().readProject(scope.key,{limit:query.limit??20,...(query.state!==undefined?{state:query.state}:{}),...(query.agentId!==undefined?{agentId:query.agentId}:{}),...(query.taskId!==undefined?{taskId:query.taskId}:{}),...(after!==undefined?{afterAllocationId:after}:{})}),body=this.project(scope,result);
    if(body.budgetDigest!==query.expectedBudgetDigest)throw new ProjectApplicationError('CONFLICT','crew budget event window changed');
    if(result.items.some(item=>item.allocation.tenantId!==scope.key.tenantId||item.allocation.projectId!==scope.key.projectId||item.allocation.budget.currency!==result.snapshot.definition.currency||query.state!==undefined&&item.allocation.state!==query.state||query.agentId!==undefined&&item.allocation.agent.id!==query.agentId||query.taskId!==undefined&&item.allocation.taskId!==query.taskId))throw new ProjectApplicationError('STORAGE_FAILED','crew budget allocation binding');
    return fitSharedRows(CrewBudgetPageSchema,result.items,items=>{const last=items.at(-1);return {...body,total:result.total,items,nextCursor:(result.hasMore||items.length<result.items.length)&&last?encodeReadCursor(binding,{allocationId:last.allocation.allocationId}):null};});
  }
}
