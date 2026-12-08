import {z} from 'zod';
import {NativeShotSchema} from './anchor-native-schema.js';

/** Native historical values can predate narrower editor limits. No IDs, references, measured duration or layout are writable here. */
export const NativeShotFieldValuesSchema=z.strictObject({displayNo:NativeShotSchema.shape.display_no.unwrap().nullable().optional(),visualPurpose:NativeShotSchema.shape.visual_purpose.optional(),action:NativeShotSchema.shape.action.optional(),plannedSeconds:NativeShotSchema.shape.duration.shape.planned.optional(),continuityBreak:NativeShotSchema.shape.continuity_break.optional(),productionTier:NativeShotSchema.shape.production_tier.unwrap().nullable().optional(),orderKey:NativeShotSchema.shape.order_key.optional()}).refine(value=>Object.keys(value).length>0);
export type NativeShotFieldValues=z.infer<typeof NativeShotFieldValuesSchema>;
/** Callers still own their input policy. Compensation supplies server-derived historical fields; ordinary edits parse their stricter command first. */
export function applyNativeShotFieldValues(original:z.infer<typeof NativeShotSchema>,input:NativeShotFieldValues){
  const fields=NativeShotFieldValuesSchema.parse(input),value=structuredClone(original);
  if(fields.displayNo!==undefined){if(fields.displayNo===null)delete value.display_no;else value.display_no=fields.displayNo;}
  if(fields.visualPurpose!==undefined)value.visual_purpose=fields.visualPurpose;if(fields.action!==undefined)value.action=fields.action;if(fields.plannedSeconds!==undefined)value.duration={...value.duration,planned:fields.plannedSeconds};
  if(fields.continuityBreak!==undefined)value.continuity_break=fields.continuityBreak;if(fields.productionTier!==undefined){if(fields.productionTier===null)delete value.production_tier;else value.production_tier=fields.productionTier;}if(fields.orderKey!==undefined)value.order_key=fields.orderKey;
  return NativeShotSchema.parse(value);
}
