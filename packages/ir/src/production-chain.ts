import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {AdaptationProductionRecordSchema,type AdaptationProductionRecord} from './adaptation-production';
import {ScreenplayProductionRecordSchema,ScreenplayProductionRecordQuerySchema,type ScreenplayProductionRecord} from './screenplay-production';

export const PRODUCTION_CHAIN_BYTES=327680;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const ProductionChainQuerySchema=ScreenplayProductionRecordQuerySchema;
export type ProductionChainQuery=z.infer<typeof ProductionChainQuerySchema>;

/** Match the saved original relationship; the novel digest and Outline material digest have different meanings. */
export function productionChainLinkMatches(downstream:ScreenplayProductionRecord,upstream:AdaptationProductionRecord):boolean{
  const link=downstream.upstream;
  return !!link&&upstream.tenantId===downstream.tenantId&&upstream.projectKey===downstream.projectKey
    &&upstream.subjectId===downstream.subjectId&&upstream.authorId===downstream.authorId
    &&upstream.productionId===link.productionId&&upstream.intentDigest===link.intentDigest&&upstream.state==='outline_reviewed'
    &&upstream.outlineRunId===link.outlineRunId&&upstream.outlineRunDigest===link.outlineRunDigest
    &&upstream.outlineCandidateDigest===link.outlineCandidateDigest&&upstream.outlineReviewDigest===link.outlineReviewDigest;
}

export const ProductionChainSchema=z.strictObject({
  contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,
  productionId:IntakeIdSchema,intentDigest:Hash,observation:z.literal('separate_reads'),readOnly:z.literal(true),
  state:z.enum(['not_linked','upstream_not_loaded','linked_at_read']),
  upstream:AdaptationProductionRecordSchema.nullable(),downstream:ScreenplayProductionRecordSchema,
  qualityReview:z.literal('not_loaded'),complianceReview:z.literal('not_loaded'),chainDigest:Hash,
}).refine(value=>{
  const downstream=value.downstream;
  if(value.tenantId!==downstream.tenantId||value.projectKey!==downstream.projectKey||value.subjectId!==downstream.subjectId
    ||value.productionId!==downstream.productionId||value.intentDigest!==downstream.intentDigest)return false;
  if(!downstream.upstream)return value.state==='not_linked'&&value.upstream===null;
  if(value.upstream===null)return value.state==='upstream_not_loaded';
  return value.state==='linked_at_read'&&productionChainLinkMatches(downstream,value.upstream);
});
export type ProductionChain=z.infer<typeof ProductionChainSchema>;
