import {z} from 'zod';
import {RevisionRef,StableId} from './legacy/v05-schema.js';
import {WorkbenchCandidateDetailSchema} from './workbench.js';
import {WorkbenchDraftCandidateSourceSchema,WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftKeySchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';

export const WORKBENCH_DRAFT_CANDIDATE_HTTP_BYTES=1048576;
export const WorkbenchDraftCandidateSubmitSchema=z.strictObject({draftId:StableId,applicationId:WorkbenchDraftKeySchema,expectedProjectId:StableId,expectedDraftRevision:WorkbenchDraftCandidateSourceSchema.shape.draftRevision,bodyDigest:WorkbenchDraftHashSchema,expectedSnapshotRevision:RevisionRef.shape.version,expectedWriteVersion:RevisionRef.shape.version});
export type WorkbenchDraftCandidateSubmit=z.infer<typeof WorkbenchDraftCandidateSubmitSchema>;
export const WorkbenchDraftCandidateLinkSchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,origin:WorkbenchDraftCandidateSourceSchema,submit:WorkbenchDraftCandidateSubmitSchema,candidateId:StableId,commandDigest:WorkbenchDraftHashSchema,createdAt:z.iso.datetime({precision:3})})
  .refine(value=>value.origin.draftId===value.submit.draftId&&value.origin.draftRevision===value.submit.expectedDraftRevision&&value.origin.bodyDigest===value.submit.bodyDigest&&value.target.projectId===value.submit.expectedProjectId);
export type WorkbenchDraftCandidateLink=z.infer<typeof WorkbenchDraftCandidateLinkSchema>;
export const WorkbenchDraftCandidateQuerySchema=z.strictObject({cursor:z.string().min(1).max(4096).optional(),limit:z.coerce.number().int().min(1).max(50).optional()});
export type WorkbenchDraftCandidateQuery=z.infer<typeof WorkbenchDraftCandidateQuerySchema>;
export const WorkbenchDraftCandidatePageSchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,draftId:StableId,items:z.array(WorkbenchDraftCandidateLinkSchema).max(50),nextCursor:z.string().min(1).max(4096).nullable()});
export const WorkbenchDraftCandidateReceiptLookupSchema=z.strictObject({operation:z.literal('draft_submit'),key:WorkbenchDraftKeySchema,expectedDigest:WorkbenchDraftHashSchema.optional()});
export const WorkbenchDraftCandidateReceiptResultSchema=z.discriminatedUnion('state',[
  z.strictObject({contractVersion:z.literal(1),state:z.literal('unresolved'),operation:z.literal('draft_submit'),key:WorkbenchDraftKeySchema}),
  z.strictObject({contractVersion:z.literal(1),state:z.literal('confirmed'),link:WorkbenchDraftCandidateLinkSchema,candidate:WorkbenchCandidateDetailSchema})
]);
