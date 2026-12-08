import {z} from 'zod';
import {ModePinSchema} from './model-mode.js';
import {ShotFrameQuerySchema} from './shot-frame-context.js';

const Text=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
/** Unfinished author input, never a workflow, transport configuration or execution command. */
export const FrameGenerationFormSchema=z.strictObject({mode:ModePinSchema.nullable(),aspectRatio:Text(64),width:Text(32),height:Text(32),sceneSlot:Text(128),instructions:Text(16000)});
export type FrameGenerationForm=z.infer<typeof FrameGenerationFormSchema>;
export const FrameGenerationSourceSelectionSchema=z.strictObject({shot:ShotFrameQuerySchema.shape.shot,style:ShotFrameQuerySchema.shape.style,props:ShotFrameQuerySchema.shape.props}).refine(value=>new Set(value.props.map(pin=>pin.id)).size===value.props.length);
export const FrameGenerationBodySchema=z.strictObject({kind:z.literal('frame_generation'),source:FrameGenerationSourceSelectionSchema,form:FrameGenerationFormSchema});
export type FrameGenerationBody=z.infer<typeof FrameGenerationBodySchema>;
