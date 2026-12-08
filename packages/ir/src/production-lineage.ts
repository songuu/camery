import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';

const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const UpstreamProductionQuerySchema=z.strictObject({productionId:IntakeIdSchema,expectedIntentDigest:Hash});
export type UpstreamProductionQuery=z.infer<typeof UpstreamProductionQuerySchema>;
/** Immutable linkage captured when creating a batch; it makes no claim about current upstream progress. */
export const ProductionLineageSchema=z.strictObject({productionId:IntakeIdSchema,intentDigest:Hash,outlineRunId:IntakeIdSchema,outlineRunDigest:Hash,outlineCandidateDigest:Hash,outlineReviewDigest:Hash,sourceDigest:Hash});
export type ProductionLineage=z.infer<typeof ProductionLineageSchema>;
export function productionLineageMatches(query:UpstreamProductionQuery|undefined,lineage:ProductionLineage|undefined):boolean{return query===undefined?lineage===undefined:lineage!==undefined&&query.productionId===lineage.productionId&&query.expectedIntentDigest===lineage.intentDigest;}
export function productionLineagesEqual(left:ProductionLineage|undefined,right:ProductionLineage|undefined):boolean{return left===undefined?right===undefined:right!==undefined&&left.productionId===right.productionId&&left.intentDigest===right.intentDigest&&left.outlineRunId===right.outlineRunId&&left.outlineRunDigest===right.outlineRunDigest&&left.outlineCandidateDigest===right.outlineCandidateDigest&&left.outlineReviewDigest===right.outlineReviewDigest&&left.sourceDigest===right.sourceDigest;}
