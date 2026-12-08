import {z} from 'zod';
import {AnchorCastingPreparationSchema} from './anchor-casting.js';

export const ANCHOR_CASTING_MEDIA_BYTES=67_108_864;
/** Binary GET address. No caller filename, MIME, filesystem path, provider URL or transform is accepted. */
export const AnchorCastingImageQuerySchema=z.strictObject({archiveDigest:AnchorCastingPreparationSchema.shape.digest});
