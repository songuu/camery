import {z} from 'zod';
import {WorkbenchExpectationSchema} from './workbench.js';
import {AnchorNativeEditCommandSchema} from './anchor-native-prepare.js';
import {StableId} from './legacy/v05-schema.js';
import {AnchorRetainedSourcesSchema} from './anchor-native-retention.js';

const ApplicationId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
// Includes JSON-escaped control characters in the complete bounded root description and labels.
export const ANCHOR_NATIVE_COMMAND_BYTES=524_288;
/** The host loads the adopted head and author identity; callers supply only an edit and exact concurrency expectations. */
export const AnchorNativePrepareCommandSchema=WorkbenchExpectationSchema.extend({applicationId:ApplicationId,expectedProjectId:StableId,edit:AnchorNativeEditCommandSchema,retainedSources:AnchorRetainedSourcesSchema.optional()})
  .refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=ANCHOR_NATIVE_COMMAND_BYTES,{message:'Native anchor command exceeds its complete JSON byte budget'});
export type AnchorNativePrepareCommand=z.infer<typeof AnchorNativePrepareCommandSchema>;
export type AnchorNativeEditPreparation=Pick<AnchorNativePrepareCommand,'edit'|'retainedSources'>;
