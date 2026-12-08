import {z} from 'zod';
import {StableId,DialogueLine} from './schema';
import {IntakeIdSchema} from './trend-intake';
import {NativeTrendListQuerySchema,NativeTrendTextQuerySchema,NativeTrendSelectorSchema} from './native-trend-source';
import {TrendReviewSourceHeadSchema} from './trend-review';

export const TREND_REVIEW_SOURCE_BYTES=131072;
const nativeId=StableId.refine(value=>value.length===26),count=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Cursor=z.string().min(1).max(4096);
const text=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed());
export const TrendReviewSourceAddressSchema=z.strictObject({mode:z.enum(['native','candidate']),candidateId:nativeId.optional(),sourceKind:z.enum(['manual','development','outline','screenplay']).optional()}).refine(value=>value.mode==='candidate'?value.candidateId!==undefined&&value.sourceKind!==undefined:value.candidateId===undefined&&value.sourceKind===undefined);
export type TrendReviewSourceAddress=z.infer<typeof TrendReviewSourceAddressSchema>;
export const TrendReviewSourcesQuerySchema=z.strictObject({address:TrendReviewSourceAddressSchema,query:NativeTrendListQuerySchema}).refine(value=>value.query.limit<=20);
export type TrendReviewSourcesQuery=z.infer<typeof TrendReviewSourcesQuerySchema>;
export const TrendReviewSourceTextQuerySchema=z.strictObject({address:TrendReviewSourceAddressSchema,query:NativeTrendTextQuerySchema});
export type TrendReviewSourceTextQuery=z.infer<typeof TrendReviewSourceTextQuerySchema>;
export function trendReviewAddressesEqual(left:TrendReviewSourceAddress,right:TrendReviewSourceAddress){return left.mode===right.mode&&left.candidateId===right.candidateId&&left.sourceKind===right.sourceKind;}
export function trendReviewHeadMatches(address:TrendReviewSourceAddress,source:z.infer<typeof TrendReviewSourceHeadSchema>){return address.mode==='native'?source.kind==='native_head':source.kind==='candidate_preview'&&source.candidate.candidateId===address.candidateId&&source.candidate.sourceKind===address.sourceKind;}
const HeaderFields=z.strictObject({selector:NativeTrendSelectorSchema,label:text(400),textLength:count,preview:text(160),episodeId:nativeId.nullable(),voiceKind:DialogueLine.shape.kind.nullable()});
const headerValid=(value:z.infer<typeof HeaderFields>)=>value.preview.length<=value.textLength&&(value.selector.stage==='screenplay'?value.episodeId!==null:value.episodeId===null)&&(value.selector.collection==='lines'?value.voiceKind!==null:value.voiceKind===null);
const Header=HeaderFields.refine(headerValid);
const binding={contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,address:TrendReviewSourceAddressSchema,source:TrendReviewSourceHeadSchema,headDigest:Hash,readOnly:z.literal(true),responseDigest:Hash};
export const TrendReviewSourcesSchema=z.strictObject({...binding,stage:z.enum(['proposal','screenplay']),items:z.array(Header).max(20),total:count.max(20000),nextCursor:Cursor.nullable(),sourceStatus:z.literal('discovery_metadata')}).refine(value=>value.source.projectKey===value.projectKey&&trendReviewHeadMatches(value.address,value.source)&&value.items.length<=value.total&&(value.nextCursor===null||value.items.length>0)&&value.items.every(row=>row.selector.stage===value.stage)&&new Set(value.items.map(row=>JSON.stringify(row.selector))).size===value.items.length);
export type TrendReviewSources=z.infer<typeof TrendReviewSourcesSchema>;
export const TrendReviewSourceTextSchema=z.strictObject({...binding,selection:HeaderFields.extend({text:text(10000),start:count,end:count,nextOffset:count.nullable()}).refine(headerValid),selectionDigest:Hash,sourceStatus:z.literal('actual_source_text')}).refine(value=>{
  const selected=value.selection;
  return value.source.projectKey===value.projectKey&&trendReviewHeadMatches(value.address,value.source)&&selected.start<=selected.end&&selected.end<=selected.textLength&&selected.end-selected.start===selected.text.length
    &&(selected.nextOffset===(selected.end<selected.textLength?selected.end:null))&&(selected.end>selected.start||selected.start===selected.textLength);
});
export type TrendReviewSourceText=z.infer<typeof TrendReviewSourceTextSchema>;
export const TrendReviewConfigurationsQuerySchema=z.strictObject({cursor:Cursor.optional()});
export type TrendReviewConfigurationsQuery=z.infer<typeof TrendReviewConfigurationsQuerySchema>;
export const TrendReviewConfigurationsSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,items:z.array(z.strictObject({version:IntakeIdSchema,configHash:Hash,timeZone:z.string().min(1).max(100),collectorCount:count.max(128),scheduleEnabled:z.boolean()})).max(20),nextCursor:Cursor.nullable(),readOnly:z.literal(true),sourceStatus:z.literal('saved_configuration_metadata'),responseDigest:Hash}).refine(value=>new Set(value.items.map(row=>row.version)).size===value.items.length&&(value.nextCursor===null||value.items.length===20));
export type TrendReviewConfigurations=z.infer<typeof TrendReviewConfigurationsSchema>;
