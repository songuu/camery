import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {z} from 'zod';
import {TrendRuleError,type TrendObservation} from './engine.js';
import {compareNewestTrendObservations} from './observation-time.js';

export const TrendDifferentiationSegmentSchema=z.strictObject({id:IntakeIdSchema,version:IntakeIdSchema,field:z.string().min(1).max(100),text:z.string().min(1).max(10_000),mechanism:z.string().min(1).max(500)}).refine(segment=>segment.text.includes(segment.mechanism)&&segment.mechanism.trim().length>0&&[segment.field,segment.text,segment.mechanism].every(value=>value.isWellFormed()&&!value.includes('\0')));
export type TrendDifferentiationSegment=z.infer<typeof TrendDifferentiationSegmentSchema>;
/** JavaScript string offsets, measured in UTF-16 code units; end is exclusive. */
export interface LiteralPosition{start:number;end:number}
export interface TrendLiteralMatch{
  signalId:string;itemId:string;collectorId:string;platform:string;url:string;collectedAt:string;publishedAt:string|null;receivedAt:string;
  field:'title'|'summary'|'quote';positions:LiteralPosition[];
}
export interface TrendDifferentiationResult{
  segment:TrendDifferentiationSegment;windowStart:string;windowEnd:string;status:'repeated_literal'|'insufficient_evidence';
  distinctItemCount:number;minDistinctItems:number;matches:TrendLiteralMatch[];segmentPositions:LiteralPosition[];
  mechanismsToAvoid:string[];suggestions:string[];evidenceNote:string;
}
export interface AnalyzeTrendDifferentiationInput{segment:TrendDifferentiationSegment;observations:readonly TrendObservation[];asOf:string;minDistinctItems?:number}
function positions(text:string,literal:string):LiteralPosition[]{
  const result:LiteralPosition[]=[];let index=text.indexOf(literal);
  while(index!==-1){result.push({start:index,end:index+literal.length});index=text.indexOf(literal,index+1);}
  return result;
}

/** Literal evidence only: the supplied mechanism must occur verbatim in the supplied segment. */
export function analyzeTrendDifferentiation(input:AnalyzeTrendDifferentiationInput):TrendDifferentiationResult{
  const parsed=TrendDifferentiationSegmentSchema.safeParse(input.segment),end=Date.parse(input.asOf),threshold=input.minDistinctItems??3;
  if(!parsed.success||!Number.isFinite(end)||!Number.isSafeInteger(threshold)||threshold<1||threshold>100||input.observations.length>20_000)throw new TrendRuleError('differentiation input');
  const segment=parsed.data,start=end-30*86_400_000,matches:TrendLiteralMatch[]=[];
  const seen=new Set<string>(),items=new Set<string>();let positionCount=0;
  const observations=[...input.observations].sort(compareNewestTrendObservations);
  for(const observation of observations){
    const record=observation.record,sourceAt=Date.parse(record.publishedAt??record.collectedAt),receivedAt=Date.parse(observation.receivedAt),collectedAt=Date.parse(record.collectedAt);
    if(![sourceAt,receivedAt,collectedAt].every(Number.isFinite))throw new TrendRuleError('differentiation timestamps');
    if(sourceAt<start||sourceAt>=end||receivedAt>=end||collectedAt>=end||seen.has(observation.signalId))continue;
    seen.add(observation.signalId);
    for(const field of ['title','summary','quote'] as const){
      const locations=positions(record[field],segment.mechanism);if(!locations.length)continue;
      positionCount+=locations.length;if(positionCount>100_000)throw new TrendRuleError('differentiation result capacity');
      items.add(observation.itemId);
      matches.push({signalId:observation.signalId,itemId:observation.itemId,collectorId:observation.collectorId,platform:record.platform,url:record.url,collectedAt:record.collectedAt,publishedAt:record.publishedAt,receivedAt:observation.receivedAt,field,positions:locations});
    }
  }
  const repeated=items.size>=threshold;
  return {
    segment:{...segment},windowStart:new Date(start).toISOString(),windowEnd:new Date(end).toISOString(),status:repeated?'repeated_literal':'insufficient_evidence',distinctItemCount:items.size,minDistinctItems:threshold,matches,segmentPositions:positions(segment.text,segment.mechanism),
    mechanismsToAvoid:repeated?[segment.mechanism]:[],
    suggestions:repeated?[
      '不要直接沿用已命中的机制字面表达；先人工确认这些来源是否采用相同因果推进方式。',
      '重新设计触发条件、人物目标、行动约束或结果代价，并用新片段说明与各来源的具体差别。',
      '补充改变后的机制与来源位置对照；仅替换名称或近义词不能证明已经形成差异。',
    ]:[
      '不同来源条目数量未达到阈值，先补充近三十天同口径材料并人工核对机制。',
      '保留当前片段与机制的对应位置，明确拟改变的因果关系或行动约束；未命中字面不代表已证明原创。',
    ],
    evidenceNote:`仅依据近三十天标题、概要和短引用中与人工机制完全相同的文字线索；共 ${items.size} 个不同条目，阈值 ${threshold}。位置采用 UTF-16 半开区间，不做语义认定，不代表完整正文检索、侵权判断或机会评估。`,
  };
}
