import {z} from 'zod';
import {VoiceCastingModePinSchema,VoiceCastingAudioSpecSchema} from '@camery/ir/voice-casting';

export const VOICE_CASTING_PROFILE_BYTES=1_048_576;
export const VOICE_CASTING_EXECUTION_BYTES=16_777_216;
export const VOICE_CASTING_RECORD_BYTES=20_971_520;
/** Accepted declaration spellings only; actual reference bytes still require the PCM16 WAV probe. */
export const VoiceCastingWavMimeSchema=z.enum(['audio/wav','audio/x-wav','audio/wave','audio/vnd.wave']);
const Slug=z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$(?![\s\S])/),Parameter=z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/),Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
/** Trusted installation only. Workflow/connection/reference mappings never come from a browser command. */
export const VoiceCastingProfileSchema=z.strictObject({id:Slug,connectionId:Id,connectorProfile:Slug,mode:VoiceCastingModePinSchema,
  workflow:z.record(z.string(),z.json()),mappings:z.array(z.strictObject({parameter:Parameter,nodeId:Parameter,inputPath:z.array(z.string().min(1).max(128)).min(1).max(16)})).min(2).max(32),staticParameters:z.record(Parameter,z.json()),
  parameters:z.strictObject({text:Parameter,instructions:Parameter,seed:Parameter.nullable()}),
  pronunciation:z.strictObject({parameter:Parameter,format:z.literal('camery.voice-pronunciation/1')}).nullable(),
  referenceSlots:z.strictObject({identity:Slug.nullable(),clone:Slug.nullable()}),referenceParameters:z.record(Slug,Parameter),
  output:z.strictObject({nodeId:Parameter,key:z.literal('audio'),expectedAudio:z.literal(1),audio:VoiceCastingAudioSpecSchema})
});
export type VoiceCastingProfile=z.infer<typeof VoiceCastingProfileSchema>;
export class VoiceCastingPreparationError extends Error{
  override readonly name='VoiceCastingPreparationError';
  constructor(readonly code:'INVALID_INPUT'|'INVALID_GRAPH'|'STALE_SOURCE'|'CONFLICT'|'INPUT_LIMIT'|'PROFILE_MISMATCH'|'UNSUPPORTED_MODE',readonly context:string){super(`Voice casting preparation ${code}: ${context}`);}
}
