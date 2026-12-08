import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';
import {GenerationScopeSchema} from './integration-generation.js';
import {WorkbenchDraftTargetSchema,WorkbenchDraftRevisionSchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {GenerationTaskSnapshotSchema} from './generation-tasks.js';
import {GenerationMediaPageSchema} from './generation-media.js';

export const GENERATION_SHOT_QUERY_BYTES=8192,GENERATION_SHOT_PAGE_BYTES=2162688,GENERATION_SHOT_PAGE_SIZE=4;
export const GenerationShotSourceSchema=z.strictObject({target:WorkbenchDraftTargetSchema,shot:RevisionRef,contextDigest:WorkbenchDraftHashSchema,draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,linkId:StableId});
export const GenerationShotAnchorSchema=z.strictObject({generationId:StableId,source:GenerationShotSourceSchema});
export const GenerationShotCursorSchema=z.strictObject({scope:GenerationScopeSchema,anchorGenerationId:StableId,target:WorkbenchDraftTargetSchema,shotId:StableId,ceiling:StableId,after:StableId,digest:WorkbenchDraftHashSchema});
export const GenerationShotQuerySchema=z.strictObject({anchorGenerationId:StableId,cursor:GenerationShotCursorSchema.optional()});
export const GenerationShotDossierSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,anchor:GenerationShotAnchorSchema,queryDigest:WorkbenchDraftHashSchema,ceiling:StableId.nullable(),items:z.array(z.strictObject({source:GenerationShotSourceSchema,task:GenerationTaskSnapshotSchema,media:GenerationMediaPageSchema})).max(GENERATION_SHOT_PAGE_SIZE),next:GenerationShotCursorSchema.nullable(),observedAt:z.iso.datetime({precision:3}),formalAdoption:z.literal('not_read'),meaning:z.literal('owned_shot_generation_attempt_page_only'),digest:WorkbenchDraftHashSchema});
export type GenerationShotSource=z.infer<typeof GenerationShotSourceSchema>;
export type GenerationShotQuery=z.infer<typeof GenerationShotQuerySchema>;
export type GenerationShotDossier=z.infer<typeof GenerationShotDossierSchema>;
