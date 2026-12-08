import { z } from 'zod';
const version = z.string().regex(/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/);
const slug = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$/);
const verification = z.enum(['unverified', 'documented', 'locally_verified']);
const evidence = <T extends z.ZodType>(schema: T) => z.strictObject({ value: schema.nullable(), source: z.string().min(1), modeVersion: version, verification, evaluationIds: z.array(z.string().min(1)) })
  .refine(value => value.verification !== 'locally_verified' || value.evaluationIds.length > 0, 'Local verification requires evaluation evidence');
const size = z.strictObject({ width: z.int().positive(), height: z.int().positive() });
const section = z.enum(['identity', 'appearance', 'anchorLighting', 'action', 'expression', 'camera', 'dramaticLighting', 'style', 'instructions', 'content']);
const recipe = z.strictObject({ sections: z.array(section).min(1).refine(values => new Set(values).size === values.length), separator: z.string().max(20), prefix: z.string().max(1000) });
export const ModeDefinition = z.strictObject({
  id: slug, version, kind: z.enum(['llm', 'image', 'video', 'tts', 'lipsync']), connector: z.strictObject({ kind: z.enum(['openai', 'comfyui', 'fal']), profile: slug }),
  capabilities: z.strictObject({
    durationSeconds: evidence(z.strictObject({ min: z.number().positive(), max: z.number().positive() }).refine(value => value.min <= value.max)),
    maxReferenceImages: evidence(z.int().nonnegative()), firstFrame: evidence(z.boolean()), lastFrame: evidence(z.boolean()), nativeAudio: evidence(z.boolean()), lipsync: evidence(z.boolean()),
    aspectRatios: evidence(z.array(z.string().regex(/^\d+:\d+$/))), resolutions: evidence(z.array(size)),
    inputSlots: evidence(z.array(z.strictObject({ name: slug, modality: z.enum(['image', 'audio', 'video', 'text']) })).refine(values => new Set(values.map(v => v.name)).size === values.length)),
    promptLimits: evidence(z.strictObject({ unit: z.enum(['characters', 'tokens', 'bytes']), softMax: z.int().positive().nullable(), hardMax: z.int().positive().nullable() }).refine(value => value.softMax === null || value.hardMax === null || value.softMax <= value.hardMax)),
    maxConcurrency: evidence(z.int().positive()),
  }),
  compiler: z.strictObject({ anchor: recipe.optional(), keyframe: recipe.optional(), video: recipe.optional(), text: recipe.optional(), speech: recipe.optional() }).refine(value => Object.keys(value).length > 0),
  cost: evidence(z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), unit: z.enum(['token', 'image', 'second', 'request']), amount: z.string().regex(/^\d+(?:\.\d+)?$/) })),
  quality: z.strictObject({ passed: z.int().nonnegative().nullable(), total: z.int().positive().nullable(), evaluationIds: z.array(z.string().min(1)), commonFailures: z.array(z.string().min(1)) })
    .refine(value => value.passed === null && value.total === null || value.passed !== null && value.total !== null && value.passed <= value.total && value.evaluationIds.length > 0),
}).superRefine((mode, ctx) => {
  for (const value of [...Object.values(mode.capabilities), mode.cost]) if (value.modeVersion !== mode.version) ctx.addIssue({ code: 'custom', message: 'Evidence applies to a different mode version' });
  if ((mode.kind === 'llm') !== (mode.connector.kind === 'openai')) ctx.addIssue({ code: 'custom', message: 'Connector kind does not support this mode kind' });
  if (mode.compiler.keyframe?.sections.includes('anchorLighting') || mode.compiler.video?.sections.includes('anchorLighting')) ctx.addIssue({ code: 'custom', message: 'Neutral anchor lighting cannot leak to dramatic output' });
  if (mode.compiler.speech&&(mode.kind!=='tts'||mode.compiler.speech.sections.some(value=>!['identity','expression','instructions'].includes(value)))) ctx.addIssue({ code: 'custom', message: 'Speech instructions require a TTS mode and identity/expression/instructions sections; spoken text is a separate workflow input' });
});
export type ModeDefinition = z.infer<typeof ModeDefinition>;
export interface ModePin { id: string; version: string; digest: string }
export {slug as ModeSlotNameSchema,section as ModeSectionSchema,size as ModeResolutionSchema};
export const ModePinSchema=z.strictObject({id:slug,version,digest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/)});
