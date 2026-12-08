import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';

export const WorkbenchDraftKeySchema=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export const WorkbenchDraftHashSchema=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
// PostgreSQL bigint revisions never pass through a JavaScript number.
export const WorkbenchDraftRevisionSchema=z.string().regex(/^[1-9][0-9]{0,18}$(?![\s\S])/).refine(value=>value.length<19||value<='9223372036854775807');
export const WorkbenchDraftOwnerSchema=z.strictObject({tenantId:WorkbenchDraftKeySchema,projectId:WorkbenchDraftKeySchema,authorId:WorkbenchDraftKeySchema});
export const WorkbenchDraftTargetSchema=z.strictObject({tenantId:StableId,projectId:StableId});
/** Published candidate provenance carries no private draft body. */
export const WorkbenchDraftCandidateSourceSchema=z.strictObject({draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,bodyKind:z.enum(['shot_fields','shot_structure'])});
export type WorkbenchDraftCandidateSource=z.infer<typeof WorkbenchDraftCandidateSourceSchema>;
