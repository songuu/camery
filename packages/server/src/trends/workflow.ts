import {z} from 'zod';
import type {DurableStore,Json,Task,Workflow} from '@camery/durable';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendDateSchema,TrendDigestConfigSchema} from '@camery/ir/trends';
import type {TrendDigestConfig} from '@camery/ir/trends';
import {TrendsError} from './contracts.js';
import type {TrendDigestStore} from './contracts.js';
import {digestIdentity,trendConfig,trendDigest,trendInstant,trendSnapshot,trendTenant} from './data.js';
import {digestDueAt,nextTrendDate,trendDate} from './time.js';

export const TREND_DIGEST_WORKFLOW={name:'camery.trends.daily',version:1} as const;
const CommandSchema=z.strictObject({tenantId:IntakeIdSchema,date:TrendDateSchema,config:TrendDigestConfigSchema});
type Command=z.infer<typeof CommandSchema>;
const PublicationSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.enum(['published','replayed']),digestId:z.string().regex(/^digest_[a-f0-9]{64}$(?![\s\S])/)}),
  z.strictObject({kind:z.literal('disabled')}),
]);
function command(input:unknown):Command{const parsed=CommandSchema.safeParse(trendSnapshot(input));if(!parsed.success)throw new TrendsError('INVALID_INPUT','daily workflow command');return parsed.data;}
/** Small validated JSON commands and pointers only; full reports stay in the trends store, outside the 1 MiB journal limit. */
function json(value:unknown):Json{return JSON.parse(JSON.stringify(value)) as Json;}
async function enqueue(durable:Pick<DurableStore,'enqueue'>,value:Command):Promise<Task>{
  return durable.enqueue({tenantId:value.tenantId,taskId:digestIdentity(value.tenantId,value.date,value.config.version),workflow:TREND_DIGEST_WORKFLOW.name,version:TREND_DIGEST_WORKFLOW.version,input:json(value),availableAt:digestDueAt(value.date,value.config),maxAttempts:100});
}
/** Bootstrap is retryable: a crash after creating the schedule but before enqueue is repaired by the same start call. */
export async function startTrendDigestSchedule(store:Pick<TrendDigestStore,'startSchedule'>,durable:Pick<DurableStore,'enqueue'>,tenantId:string,config:TrendDigestConfig,firstDate:string,now=()=>new Date().toISOString()):Promise<Task>{
  const value=command({tenantId:trendTenant(tenantId),config:trendConfig(config),date:trendDate(firstDate)}),at=trendInstant(now());
  await store.startSchedule(value.tenantId,value.config,value.date,at);return enqueue(durable,value);
}
/** One persisted due task per local date. The next task is enqueued before success, so interrupted chaining replays safely. */
export function createTrendDigestWorkflow(store:Pick<TrendDigestStore,'publish'|'isScheduleEnabled'>,durable:Pick<DurableStore,'enqueue'>,now=()=>new Date().toISOString()):Workflow{
  return {...TREND_DIGEST_WORKFLOW,async run(input,context){
    const value=command(input),hash=trendDigest(value.config),id=digestIdentity(value.tenantId,value.date,value.config.version);
    if(context.task.tenantId!==value.tenantId||context.task.taskId!==id)throw new TrendsError('INVALID_INPUT','workflow identity');
    const publication=PublicationSchema.parse(await context.step('publish-digest',{kind:'replayable',input:json(value)},async()=>{
      const result=await store.publish(value.tenantId,value.config,value.date,trendInstant(now()));
      return result.kind==='disabled'?{kind:'disabled'}:{kind:result.kind,digestId:result.digest.digestId};
    }));
    if(publication.kind==='disabled')return {kind:'disabled',digestId:id};
    if(publication.digestId!==id)throw new TrendsError('STORAGE_FAILED','publication pointer');
    await context.step('enqueue-next-day',{kind:'replayable',input:json(value)},async()=>{
      if(!await store.isScheduleEnabled(value.tenantId,value.config.version,hash))return {kind:'disabled'};
      const date=nextTrendDate(value.date,value.config.timeZone),next=await enqueue(durable,{...value,date});
      return {kind:'queued',taskId:next.taskId,date};
    });
    return {kind:'delivered',digestId:id};
  }};
}
