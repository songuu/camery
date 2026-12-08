import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {CrewIdSchema} from './crew';

const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),decimal=z.string().max(128).regex(/^(0|[1-9][0-9]*)$(?![\s\S])/),hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),cursor=z.string().min(1).max(4096);
const amounts=z.strictObject({steps:decimal,tokens:decimal,costMicros:decimal}),numericAmounts=z.strictObject({steps:count,tokens:count,costMicros:count});
const scope={contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema};
const pin=z.strictObject({id:z.string().regex(/^[a-z][a-z0-9.-]{0,79}$(?![\s\S])/),version:z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),digest:hash});
const allocation=z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,taskId:CrewIdSchema,allocationId:CrewIdSchema,agent:pin,budget:z.strictObject({maxSteps:count.min(1).max(1000),maxTokens:count,maxCostMicros:count,currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/)}),taskFingerprint:hash,state:z.enum(['held','settled']),confirmation:z.strictObject({actorId:CrewIdSchema,receiptId:CrewIdSchema,reference:CrewIdSchema,actual:numericAmounts}).nullable()}).refine(value=>(value.state==='settled')===(value.confirmation!==null));
export const CrewBudgetCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),readOnly:z.literal(true)});
export const CrewBudgetHeaderSchema=z.strictObject({...scope,budgetDigest:hash,currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),limits:numericAmounts,held:amounts,settled:amounts,used:amounts,remaining:amounts,debt:amounts,allocations:z.strictObject({total:decimal,held:decimal,settled:decimal}),lastEventId:decimal,eventCount:decimal,sourceStatus:z.literal('budget_ledger_snapshot'),taskUsage:z.literal('not_loaded'),paymentStatus:z.literal('not_loaded')});
export type CrewBudgetHeader=z.infer<typeof CrewBudgetHeaderSchema>;
export const CrewBudgetPageQuerySchema=z.strictObject({expectedBudgetDigest:hash,state:z.enum(['held','settled']).optional(),agentId:pin.shape.id.optional(),taskId:CrewIdSchema.optional(),cursor:cursor.optional(),limit:count.min(1).max(50).optional()});
export type CrewBudgetPageQuery=z.infer<typeof CrewBudgetPageQuerySchema>;
export const CrewBudgetRangeQuerySchema=CrewBudgetPageQuerySchema.omit({cursor:true,limit:true});
export type CrewBudgetRangeQuery=z.infer<typeof CrewBudgetRangeQuerySchema>;
export const CrewBudgetRangeSchema=z.strictObject({...scope,budgetDigest:hash,currency:CrewBudgetHeaderSchema.shape.currency,filters:z.strictObject({state:z.enum(['held','settled']).nullable(),agentId:pin.shape.id.nullable(),taskId:CrewIdSchema.nullable()}),allocations:CrewBudgetHeaderSchema.shape.allocations,held:amounts,settled:amounts,used:amounts,sourceStatus:z.literal('budget_ledger_range_snapshot'),coverage:z.literal('all_matching_allocations'),taskUsage:z.literal('not_loaded'),paymentStatus:z.literal('not_loaded')}).refine(value=>{
  const counts=value.allocations;
  return BigInt(counts.total)===BigInt(counts.held)+BigInt(counts.settled)
    &&(value.filters.state!=='held'||counts.settled==='0')&&(value.filters.state!=='settled'||counts.held==='0')
    &&(['steps','tokens','costMicros'] as const).every(key=>BigInt(value.used[key])===BigInt(value.held[key])+BigInt(value.settled[key])&&(counts.held!=='0'||value.held[key]==='0')&&(counts.settled!=='0'||value.settled[key]==='0'));
});
export type CrewBudgetRange=z.infer<typeof CrewBudgetRangeSchema>;
/** Range amounts describe a subset of the same original global event snapshot. */
export function crewBudgetRangeFitsSnapshot(value:CrewBudgetRange,header:Pick<CrewBudgetHeader,'budgetDigest'|'currency'|'allocations'|'held'|'settled'|'used'>):boolean{
  if(value.budgetDigest!==header.budgetDigest||value.currency!==header.currency)return false;
  if((['total','held','settled'] as const).some(key=>BigInt(value.allocations[key])>BigInt(header.allocations[key])))return false;
  if((['held','settled','used'] as const).some(state=>(['steps','tokens','costMicros'] as const).some(key=>BigInt(value[state][key])>BigInt(header[state][key]))))return false;
  if(value.filters.agentId!==null||value.filters.taskId!==null)return true;
  const states=value.filters.state===null?(['held','settled'] as const):[value.filters.state];
  return states.every(state=>value.allocations[state]===header.allocations[state]&&(['steps','tokens','costMicros'] as const).every(key=>value[state][key]===header[state][key]));
}
export const CrewBudgetItemSchema=z.strictObject({allocation,task:z.strictObject({tenantId:IntakeIdSchema,taskId:CrewIdSchema,workflow:z.string().min(1).max(200),version:count.min(1),status:z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled']),attempts:count,fence:count})}).refine(value=>value.task.tenantId===value.allocation.tenantId&&value.task.taskId===value.allocation.taskId);
export const CrewBudgetPageSchema=z.strictObject({...scope,budgetDigest:hash,total:decimal,items:z.array(CrewBudgetItemSchema).max(50),nextCursor:cursor.nullable()});
export type CrewBudgetPage=z.infer<typeof CrewBudgetPageSchema>;
