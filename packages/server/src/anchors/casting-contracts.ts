import {z} from 'zod';

export const ANCHOR_CASTING_PROFILE_BYTES=1_048_576;
export const ANCHOR_CASTING_EXECUTION_BYTES=16_777_216;
export const ANCHOR_CASTING_RECORD_BYTES=20_971_520;

const Slug=z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$(?![\s\S])/);
const Parameter=z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/);
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
/** Installed host configuration. Neither a public command nor a browser may supply a workflow or connection. */
export const AnchorCastingProfileSchema=z.strictObject({
  id:Slug,connectionId:Id,connectorProfile:Slug,
  mode:z.strictObject({id:Slug,version:z.string().min(1).max(100),digest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/)}),
  workflow:z.record(z.string(),z.json()),
  mappings:z.array(z.strictObject({parameter:Parameter,nodeId:Parameter,inputPath:z.array(z.string().min(1).max(128)).min(1).max(16)})).min(4).max(32),
  staticParameters:z.record(Parameter,z.json()),
  parameters:z.strictObject({prompt:Parameter,seed:Parameter,width:Parameter,height:Parameter}),
  referenceSlots:z.strictObject({root:Slug.nullable(),style:Slug.nullable()}),
  referenceParameters:z.record(Slug,Parameter),
  expectedImages:z.literal(1)
});
export type AnchorCastingProfile=z.infer<typeof AnchorCastingProfileSchema>;
export class AnchorCastingPreparationError extends Error{
  override readonly name='AnchorCastingPreparationError';
  constructor(readonly code:'INVALID_INPUT'|'INVALID_GRAPH'|'NOT_FOUND'|'STALE_SOURCE'|'CONFLICT'|'INPUT_LIMIT'|'PROFILE_MISMATCH'|'UNSUPPORTED_MODE',readonly context:string){super(`Anchor casting preparation ${code}: ${context}`);}
}
