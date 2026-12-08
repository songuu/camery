import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';

const Raw=z.string().max(262144).refine(value=>value.isWellFormed()&&!value.includes('\0'));
/** Unfinished editor input is a draft, separate from a valid native operation. */
export const ShotFieldFormSchema=z.strictObject({shot:RevisionRef,displayNo:Raw,visualPurpose:Raw,action:Raw,plannedSeconds:z.string().max(256),continuityBreak:Raw,productionTier:z.enum(['','still_motion','first_frame_animation','video','lipsync'])});
export type ShotFieldForm=z.infer<typeof ShotFieldFormSchema>;
export const StructurePartFormSchema=z.strictObject({id:StableId,displayNo:Raw,visualPurpose:Raw,action:Raw,planned:Raw.max(256),measured:Raw.max(256),boundaryAfter:z.enum(['','source_start','source_end'])});
export type StructurePartForm=z.infer<typeof StructurePartFormSchema>;
export const ShotStructureFormSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('split'),target:RevisionRef,parts:z.array(StructurePartFormSchema).min(2).max(16)}),
  z.strictObject({kind:z.literal('merge'),start:RevisionRef,end:RevisionRef.nullable(),template:RevisionRef.nullable(),into:StructurePartFormSchema})
]);
export type ShotStructureForm=z.infer<typeof ShotStructureFormSchema>;
