import {z} from 'zod';
import {VoiceCastingPreparationSchema} from './voice-casting.js';

export const VOICE_CASTING_MEDIA_BYTES=67_108_864;
/** Measured complete PCM16 WAV evidence, shared with the server decoder. No browser or Node runtime dependency. */
export const VoiceCastingAudioSummarySchema=z.strictObject({mime:z.literal('audio/wav'),codec:z.literal('pcm_s16le'),sha256:VoiceCastingPreparationSchema.shape.digest,bytes:z.int().min(44).max(VOICE_CASTING_MEDIA_BYTES),sampleRate:z.int().min(8000).max(192000),channels:z.int().min(1).max(2),sampleFrames:z.int().positive().max(33_554_432),durationSeconds:z.number().positive(),peakMagnitude:z.int().nonnegative().max(32768)})
  .refine(value=>value.durationSeconds===value.sampleFrames/value.sampleRate,{message:'Duration must equal the actual decoded sample-frame ratio'});
export type VoiceCastingAudioSummary=z.infer<typeof VoiceCastingAudioSummarySchema>;
/** Binary original address; no path, provider URL, MIME override or transformation. */
export const VoiceCastingAudioQuerySchema=z.strictObject({archiveDigest:VoiceCastingPreparationSchema.shape.digest});
