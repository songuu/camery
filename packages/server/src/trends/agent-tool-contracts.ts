import type {OutputContract} from '@camery/methods';
import {NATIVE_TREND_FIELDS} from '@camery/ir/native-trend-source';

const object=(properties:Record<string,OutputContract>,required=Object.keys(properties)):OutputContract=>({type:'object',properties,required,additionalProperties:false});
const string=(max=200):OutputContract=>({type:'string',minLength:1,maxLength:max});
const number=(minimum=0,maximum=Number.MAX_SAFE_INTEGER):OutputContract=>({type:'integer',minimum,maximum});
const nullable:OutputContract={type:['string','null'],minLength:1,maxLength:200};
const position=object({start:number(),end:number(1)});
const positions:OutputContract={type:'array',items:position,maxItems:100_000};
const selector=object({stage:{type:'string',enum:['proposal','screenplay']},collection:{type:'string',enum:Object.keys(NATIVE_TREND_FIELDS)},objectId:string(26),objectVersion:number(1),field:{type:'string',enum:[...new Set(Object.values(NATIVE_TREND_FIELDS).flat())]}});
const query=object({selector,expectedSnapshotRevision:number(1),expectedWriteVersion:number(1),configVersion:string(128),mechanisms:{type:'array',items:string(500),minItems:1,maxItems:16},range:object({start:number(),end:number(1)}),minDistinctItems:number(1,100)},['selector','expectedSnapshotRevision','expectedWriteVersion','configVersion','mechanisms']);
export const TREND_ANALYZE_TOOL_INPUT=object({mode:{type:'string',enum:['native','candidate']},query,candidateId:string(26),sourceKind:{type:'string',enum:['manual','development','outline','screenplay']}},['mode','query']);
export const TREND_READ_TOOL_INPUT=object({reportId:string(71),objectId:string(26),candidateId:{...nullable,maxLength:26},section:{type:'string',enum:['mechanisms','matches','source_positions']},mechanismIndex:number(0,15),offset:{type:'string',minLength:1,maxLength:16,description:'Copy the previous nextOffset decimal string unchanged. Omit for the first page.'},limit:number(1,50)},['reportId','objectId','candidateId','section']);
const common={reportId:string(71),reportDigest:string(64),objectId:string(26),candidateId:{...nullable,maxLength:26},sourceKind:{type:'string' as const,enum:['native_head','candidate_preview']},capturedSourceState:{type:'string' as const,enum:['current','changed','deleted','unavailable']},createdAt:string(64),asOf:string(64),humanDecision:{type:'string' as const,enum:['pending']}};
export const TREND_ANALYZE_TOOL_OUTPUT=object({...common,replayed:{type:'boolean'},mechanismCount:number(1,16),matchCount:number()});
const mechanism=object({index:number(0,15),mechanism:string(500),status:{type:'string',enum:['repeated_literal','insufficient_evidence']},distinctItemCount:number(),minDistinctItems:number(1,100),matchCount:number(),sourceOccurrenceCount:number(),evidenceNote:string(4000),suggestions:{type:'array',items:string(4000),maxItems:32},mechanismsToAvoid:{type:'array',items:string(500),maxItems:16}});
const match=object({signalId:string(71),itemId:string(69),collectorId:string(128),platform:string(128),url:string(4096),collectedAt:string(64),publishedAt:{...nullable,maxLength:64},receivedAt:string(64),field:{type:'string',enum:['title','summary','quote']},positions});
export const TREND_READ_TOOL_OUTPUT=object({...common,section:{type:'string',enum:['mechanisms','matches','source_positions']},total:number(),offset:number(),returned:number(),nextOffset:{...nullable,maxLength:20},data:object({mechanisms:{type:'array',items:mechanism,maxItems:16},matches:{type:'array',items:match,maxItems:50},sourcePositions:{type:'array',items:position,maxItems:50}})});
