import {z} from 'zod';
import {StableId} from './schema';
import {EditorialQualityConsumptionQuerySchema,EditorialQualityConsumptionSchema} from './editorial-review';
import {QualityNativeSourceQuerySchema,QualityNativeFinalizationSchema} from './quality-launch';

export const EditorialNativeConsumptionQuerySchema=EditorialQualityConsumptionQuerySchema.extend({...QualityNativeSourceQuerySchema.shape});
export type EditorialNativeConsumptionQuery=z.infer<typeof EditorialNativeConsumptionQuerySchema>;
export const EditorialNativeConsumptionSchema=z.strictObject({...EditorialQualityConsumptionSchema.shape,nativeAdoption:z.literal('replayed_with_quality_source'),nativeProjectId:StableId,episodeId:StableId,nativeSource:QualityNativeFinalizationSchema}).refine(value=>{
  const {nativeProjectId,episodeId,nativeSource,...base}=value;
  return EditorialQualityConsumptionSchema.safeParse({...base,nativeAdoption:'not_loaded'}).success&&value.source.kind==='screenplay'&&value.source.variant==='reviewed'&&value.source.objectId===episodeId&&nativeSource.target.projectId===nativeProjectId;
});
export type EditorialNativeConsumption=z.infer<typeof EditorialNativeConsumptionSchema>;
