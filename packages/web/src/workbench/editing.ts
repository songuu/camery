import {z} from 'zod';
import {ShotFieldFormSchema,type ShotFieldForm} from '@camery/ir/storyboard-edit-form';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {ShotRevisionFieldsSchema,applyShotRevisionFields,SHOT_REVISION_SHOT_BYTES,type ShotRevisionEdit,type ShotRevisionFields} from '@camery/ir/shot-revision';
import {snapshotJson} from '@camery/methods/json';
import {parseRhythmMarkerOffset} from '../rhythm-strip-draft.js';
import {ApiError} from '../api.js';

export {ShotFieldFormSchema};
export type {ShotFieldForm};
type Shot=z.infer<typeof NativeShotSchema>;
export function shotFieldForm(original:Shot,edit?:ShotRevisionEdit){try{snapshotJson(original,SHOT_REVISION_SHOT_BYTES,65536);const value=edit?applyShotRevisionFields(original,edit.fields):original;return ShotFieldFormSchema.parse({shot:{id:original.id,version:original.version},displayNo:value.display_no??'',visualPurpose:value.visual_purpose,action:value.action,plannedSeconds:String(value.duration.planned),continuityBreak:value.continuity_break??'',productionTier:value.production_tier??''});}catch{throw new ApiError('INPUT_LIMIT');}}
/** Diff against the complete original body; a previous explicit ordering edit survives a field-form commit. */
export function compileShotFieldForm(original:Shot,form:ShotFieldForm,previous?:ShotRevisionEdit):ShotRevisionEdit|null{
  if(original.id!==form.shot.id||original.version!==form.shot.version)throw new ApiError('INVALID_REQUEST');const planned=parseRhythmMarkerOffset(form.plannedSeconds);if(planned===null||planned<=0)throw new ApiError('INVALID_REQUEST');
  const fields:ShotRevisionFields={};if(previous?.fields.orderKey!==undefined)fields.orderKey=previous.fields.orderKey;
  if(form.displayNo!==(original.display_no??''))fields.displayNo=form.displayNo===''?null:form.displayNo;if(form.visualPurpose!==original.visual_purpose)fields.visualPurpose=form.visualPurpose;if(form.action!==original.action)fields.action=form.action;if(planned!==original.duration.planned)fields.plannedSeconds=planned;if(form.continuityBreak!==(original.continuity_break??''))fields.continuityBreak=form.continuityBreak===''?null:form.continuityBreak;if(form.productionTier!==(original.production_tier??''))fields.productionTier=form.productionTier===''?null:form.productionTier;
  if(Object.keys(fields).length===0)return null;const parsed=ShotRevisionFieldsSchema.safeParse(fields);if(!parsed.success)throw new ApiError('INVALID_REQUEST');return {shot:form.shot,fields:parsed.data};
}
