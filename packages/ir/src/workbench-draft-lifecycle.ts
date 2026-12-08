import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {WorkbenchDraftSchema} from './workbench-draft.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftRevisionSchema,WorkbenchDraftHashSchema,WorkbenchDraftKeySchema} from './workbench-author-types.js';

export const WORKBENCH_DRAFT_LIFECYCLE_BYTES=1638400;
export const WorkbenchDraftLifecycleOperationSchema=z.enum(['draft_archive','draft_delete']);
export type WorkbenchDraftLifecycleOperation=z.infer<typeof WorkbenchDraftLifecycleOperationSchema>;
export const WorkbenchDraftLifecycleCommandSchema=z.strictObject({expectedDraftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema});
export type WorkbenchDraftLifecycleCommand=z.infer<typeof WorkbenchDraftLifecycleCommandSchema>;
export const WorkbenchDraftArchiveReceiptSchema=z.strictObject({contractVersion:z.literal(1),operation:z.literal('draft_archive'),requestKey:WorkbenchDraftKeySchema,requestDigest:WorkbenchDraftHashSchema,draft:WorkbenchDraftSchema.refine(value=>value.archivedAt!==null)});
export const WorkbenchDraftDeleteReceiptSchema=z.strictObject({contractVersion:z.literal(1),operation:z.literal('draft_delete'),requestKey:WorkbenchDraftKeySchema,requestDigest:WorkbenchDraftHashSchema,ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,draftId:StableId,deletedDraftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,deletedAt:z.iso.datetime({precision:3})});
export const WorkbenchDraftLifecycleReceiptSchema=z.discriminatedUnion('operation',[WorkbenchDraftArchiveReceiptSchema,WorkbenchDraftDeleteReceiptSchema]);
export type WorkbenchDraftLifecycleReceipt=z.infer<typeof WorkbenchDraftLifecycleReceiptSchema>;
export const WorkbenchDraftLifecycleReceiptLookupSchema=z.strictObject({operation:WorkbenchDraftLifecycleOperationSchema,key:WorkbenchDraftKeySchema,expectedDigest:WorkbenchDraftHashSchema.optional()});
export const WorkbenchDraftLifecycleReceiptResultSchema=z.discriminatedUnion('state',[
  z.strictObject({contractVersion:z.literal(1),state:z.literal('unresolved'),operation:WorkbenchDraftLifecycleOperationSchema,key:WorkbenchDraftKeySchema}),
  z.strictObject({contractVersion:z.literal(1),state:z.literal('confirmed'),receipt:WorkbenchDraftLifecycleReceiptSchema})
]);
