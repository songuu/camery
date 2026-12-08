import {z} from 'zod';
import {StableId} from './schema';
import {IntakeIdSchema} from './trend-intake.js';

const stable=StableId.refine(value=>value.length===26);
const integer=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),positive=integer.min(1);
const required=(max:number)=>z.string().min(1).max(max).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const NATIVE_TREND_FIELDS={
  development_plans:['/brief/idea','/mainline/premise','/mainline/central_conflict','/mainline/stakes','/mainline/progression','/mainline/resolution'],
  adaptation_plans:['/adaptation/logline','/adaptation/promise','/adaptation/central_conflict','/recipe/collision','/season_engine/central_question','/season_engine/protagonist_goal','/season_engine/opposition','/season_engine/repeatable_pressure','/season_engine/escalation','/season_engine/end_state'],
  scenes:['/script_text'],beats:['/summary'],lines:['/text'],
} as const;
export const NativeTrendSelectorSchema=z.strictObject({
  stage:z.enum(['proposal','screenplay']),collection:z.enum(['development_plans','adaptation_plans','scenes','beats','lines']),
  objectId:stable,objectVersion:positive,field:required(100),
}).refine(selector=>{
  const proposal=selector.collection==='development_plans'||selector.collection==='adaptation_plans';
  return selector.stage===(proposal?'proposal':'screenplay')&&(NATIVE_TREND_FIELDS[selector.collection] as readonly string[]).includes(selector.field);
},{message:'Stage, native collection and fixed field pointer must agree'});
export type NativeTrendSelector=z.infer<typeof NativeTrendSelectorSchema>;

const expectation={expectedSnapshotRevision:positive,expectedWriteVersion:positive};
export const NativeTrendListQuerySchema=z.strictObject({
  stage:z.enum(['proposal','screenplay']),episodeId:stable.optional(),...expectation,
  cursor:z.string().max(4096).refine(value=>value.isWellFormed()&&!value.includes('\0')).optional(),limit:positive.max(50).default(20),
}).refine(query=>query.stage==='screenplay'||query.episodeId===undefined,{message:'Episode scope only applies to formal screenplay sources'});
export type NativeTrendListQuery=z.infer<typeof NativeTrendListQuerySchema>;
export const NativeTrendTextQuerySchema=z.strictObject({selector:NativeTrendSelectorSchema,...expectation,start:integer.default(0),end:positive.optional()})
  .refine(query=>query.end===undefined||(query.end>query.start&&query.end-query.start<=10_000),{message:'Explicit range must be nonempty and at most 10000 UTF-16 code units'});
export type NativeTrendTextQuery=z.infer<typeof NativeTrendTextQuerySchema>;
const range=z.strictObject({start:integer,end:positive}).refine(value=>value.start<value.end&&value.end-value.start<=10_000,{message:'Range must be nonempty and at most 10000 UTF-16 code units'});
export const NativeTrendAnalyzeSchema=z.strictObject({
  selector:NativeTrendSelectorSchema,...expectation,configVersion:IntakeIdSchema,
  mechanisms:z.array(required(500)).min(1).max(16).refine(values=>new Set(values).size===values.length),
  range:range.optional(),minDistinctItems:positive.max(100).default(3),
});
export type NativeTrendAnalyze=z.infer<typeof NativeTrendAnalyzeSchema>;
