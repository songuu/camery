import {z} from 'zod';
import {StableId} from './schema';
import {IntakeIdSchema} from './trend-intake.js';
import {NativeTrendAnalyzeSchema,NativeTrendSelectorSchema} from './native-trend-source';
import {TrendReviewReadQuerySchema} from './trend-review';

const stable=StableId.refine(value=>value.length===26);
const count=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),positive=count.min(1);
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const reason=z.string().regex(/^[A-Z_]{1,64}$(?![\s\S])/);
const role=z.enum(['development','screening']);
const name=z.string().min(1).max(200).refine(value=>value.trim()===value&&value.isWellFormed()&&Array.from(value).every(character=>{const code=character.charCodeAt(0);return code>=32&&code!==127;}));
const time=z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value);
const text=(max:number)=>z.string().min(1).max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));

/** Same command consumed by the registered trend analysis tool; candidate identity is a routing address only. */
export const TrendReviewAnalysisCommandSchema=z.strictObject({
  mode:z.enum(['native','candidate']),query:NativeTrendAnalyzeSchema,candidateId:stable.optional(),sourceKind:z.enum(['manual','development','outline','screenplay']).optional(),
}).refine(value=>value.mode==='candidate'?value.candidateId!==undefined&&value.sourceKind!==undefined:value.candidateId===undefined&&value.sourceKind===undefined,{message:'Candidate mode requires the original candidate and source address; native mode does not accept either'});
export type TrendReviewAnalysisCommand=z.infer<typeof TrendReviewAnalysisCommandSchema>;
export const TrendReviewTaskSchema=z.strictObject({schema:z.literal('camery.trend-review-task/v1'),projectId:IntakeIdSchema,role,analysis:TrendReviewAnalysisCommandSchema});
export type TrendReviewTask=z.infer<typeof TrendReviewTaskSchema>;

// Keep this wire shape independent of the Agent package; the server verifies it against the actual MethodPin schema.
const pin=z.strictObject({id:z.string().regex(/^[a-z][a-z0-9.-]{0,79}$(?![\s\S])/),version:z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$(?![\s\S])/),digest:hash});
const observation=z.strictObject({mechanismIndex:count.max(15),total:count,shown:count,unshown:count}).refine(value=>value.shown<=value.total&&value.unshown===value.total-value.shown,{message:'Observed and unobserved counts must partition the complete evidence total'});
export const TrendReviewRunReceiptSchema=z.strictObject({
  schema:z.literal('camery.trend-review-run/v1'),tenantId:IntakeIdSchema,projectId:IntakeIdSchema,taskId:name,subjectId:IntakeIdSchema,role,
  state:z.enum(['advisory','blocked']),reason:reason.nullable(),
  report:z.strictObject({
    reportId:TrendReviewReadQuerySchema.shape.reportId,reportDigest:hash,evidenceHash:hash,configHash:hash,asOf:time,
    sourceKind:z.enum(['native_head','candidate_preview']),capturedSourceState:z.enum(['current','changed','deleted','unavailable']),
    objectId:NativeTrendSelectorSchema.shape.objectId,objectVersion:positive,candidateId:stable.nullable(),
  }),
  agent:z.strictObject({pin,state:z.enum(['candidate','blocked']),reason:reason.nullable(),steps:count.max(8),charged:z.strictObject({tokens:count,costMicros:count}),usageUnknown:z.boolean()}),
  observations:z.strictObject({mechanismIndexes:z.array(count.max(15)).max(16),matches:z.array(observation).min(1).max(16),sourcePositions:z.array(observation).min(1).max(16),fullEvidenceReviewed:z.literal(false)}),
  advice:z.strictObject({limitations:text(2000),advice:text(4000)}).nullable(),
  modelClaims:z.strictObject({mechanismsReviewed:count.max(16),selectedEvidenceRows:count.max(150)}).nullable(),
  humanDecision:z.literal('pending'),settlement:z.literal('held'),
}).superRefine((value,context)=>{
  const fail=(path:(string|number)[],message:string)=>context.addIssue({code:'custom',path,message});
  if((value.report.sourceKind==='candidate_preview')!==(value.report.candidateId!==null))fail(['report','candidateId'],'Only candidate previews carry a candidate identity');
  if((value.agent.state==='candidate')!==(value.agent.reason===null))fail(['agent','reason'],'Agent state and reason must retain the actual run outcome');
  if(value.agent.pin.id!==`trend-${value.role}`)fail(['agent','pin'],'Agent profile must match the requested advisory role');
  if(value.state==='advisory'){
    if(value.reason!==null||value.agent.state!=='candidate'||value.advice===null||value.modelClaims===null)fail(['state'],'Advisory output requires a bound candidate run and separate model claims');
  }else if(value.reason===null||value.advice!==null||value.modelClaims!==null)fail(['state'],'Blocked receipts require a reason and cannot propagate unbound model advice');
  if(value.agent.state==='blocked'&&(value.state!=='blocked'||value.reason!==value.agent.reason))fail(['reason'],'A blocked Agent outcome must retain its original reason');
  const {matches,sourcePositions,mechanismIndexes}=value.observations;
  if(matches.length!==sourcePositions.length||matches.some((entry,index)=>entry.mechanismIndex!==index)||sourcePositions.some((entry,index)=>entry.mechanismIndex!==index))fail(['observations'],'Every mechanism must retain complete match and source-position totals');
  if(new Set(mechanismIndexes).size!==mechanismIndexes.length||mechanismIndexes.some((index,offset)=>index>=matches.length||(offset>0&&index<=mechanismIndexes[offset-1]!)))fail(['observations','mechanismIndexes'],'Observed mechanism indexes must be unique, ordered and within the complete report');
});
export type TrendReviewRunReceipt=z.infer<typeof TrendReviewRunReceiptSchema>;
