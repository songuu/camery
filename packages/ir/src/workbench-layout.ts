import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftRevisionSchema,WorkbenchDraftHashSchema,WorkbenchDraftKeySchema} from './workbench-draft.js';

export const WORKBENCH_LAYOUT_BODY_BYTES=524288,WORKBENCH_LAYOUT_COMMAND_BYTES=540672,WORKBENCH_LAYOUT_RECORD_BYTES=589824,WORKBENCH_LAYOUT_HTTP_BYTES=655360;
export const WorkbenchLayoutContextSchema=z.strictObject({episodeId:StableId,renditionId:StableId});
export const WorkbenchLayoutNodeSchema=z.strictObject({ref:z.strictObject({collection:z.literal('shots'),id:StableId}),x:z.number().min(0).max(100000),y:z.number().min(0).max(100000),collapsed:z.boolean()});
export const WorkbenchLayoutViewportSchema=z.strictObject({x:z.number().min(-100000).max(100000),y:z.number().min(-100000).max(100000),zoom:z.number().min(0.25).max(2.5)});
export const WorkbenchLayoutBodySchema=z.strictObject({view:z.enum(['board','table','timeline']),viewport:WorkbenchLayoutViewportSchema,nodes:z.array(WorkbenchLayoutNodeSchema).max(2000)})
  .refine(value=>new Set(value.nodes.map(node=>node.ref.id)).size===value.nodes.length&&new TextEncoder().encode(JSON.stringify(value)).byteLength<=WORKBENCH_LAYOUT_BODY_BYTES);
export type WorkbenchLayoutBody=z.infer<typeof WorkbenchLayoutBodySchema>;
export const WorkbenchLayoutPutSchema=z.strictObject({context:WorkbenchLayoutContextSchema,expectedLayoutRevision:WorkbenchDraftRevisionSchema.nullable(),expectedSnapshotRevision:RevisionRef.shape.version,expectedWriteVersion:RevisionRef.shape.version,body:WorkbenchLayoutBodySchema});
export type WorkbenchLayoutPut=z.infer<typeof WorkbenchLayoutPutSchema>;
export const WorkbenchLayoutSchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,context:WorkbenchLayoutContextSchema,layoutRevision:WorkbenchDraftRevisionSchema,body:WorkbenchLayoutBodySchema,bodyDigest:WorkbenchDraftHashSchema,sourceSnapshotRevision:RevisionRef.shape.version,sourceWriteVersion:RevisionRef.shape.version,createdAt:z.iso.datetime({precision:3}),updatedAt:z.iso.datetime({precision:3})}).refine(value=>value.createdAt<=value.updatedAt);
export type WorkbenchLayout=z.infer<typeof WorkbenchLayoutSchema>;
export const WorkbenchLayoutReceiptSchema=z.strictObject({contractVersion:z.literal(1),operation:z.literal('layout_put'),requestKey:WorkbenchDraftKeySchema,requestDigest:WorkbenchDraftHashSchema,layout:WorkbenchLayoutSchema});
export type WorkbenchLayoutReceipt=z.infer<typeof WorkbenchLayoutReceiptSchema>;
export const WorkbenchLayoutReceiptLookupSchema=z.strictObject({operation:z.literal('layout_put'),key:WorkbenchDraftKeySchema,expectedDigest:WorkbenchDraftHashSchema.optional()});
export const WorkbenchLayoutReceiptResultSchema=z.discriminatedUnion('state',[
  z.strictObject({contractVersion:z.literal(1),state:z.literal('unresolved'),operation:z.literal('layout_put'),key:WorkbenchDraftKeySchema}),
  z.strictObject({contractVersion:z.literal(1),state:z.literal('confirmed'),receipt:WorkbenchLayoutReceiptSchema})
]);

/**
 * A bounded, non-authoritative handoff record for layout recovery. It carries
 * only metadata needed to resume an explicit action; it is never a save proof.
 */
export const WorkbenchLayoutRecoverySummarySchema=z.strictObject({
  contractVersion:z.literal(1),
  schema:z.literal('camery.workbench-layout-recovery/local-v1'),
  scope:z.strictObject({tenantId:WorkbenchDraftKeySchema,userId:WorkbenchDraftKeySchema,projectId:WorkbenchDraftKeySchema}),
  nativeProjectId:WorkbenchDraftTargetSchema.shape.projectId,
  context:WorkbenchLayoutContextSchema,
  status:z.enum(['clean','local_unsaved','pending_unresolved','server_read','scope_mismatch']),
  local:z.strictObject({state:z.enum(['absent','editing','confirmed','pending']),view:WorkbenchLayoutBodySchema.shape.view.nullable(),nodeCount:z.number().int().min(0).max(2000),bodyDigest:WorkbenchDraftHashSchema.nullable(),requestKey:WorkbenchDraftKeySchema.nullable()}),
  server:z.strictObject({layoutRevision:WorkbenchDraftRevisionSchema,sourceSnapshotRevision:RevisionRef.shape.version,sourceWriteVersion:RevisionRef.shape.version,nodeCount:z.number().int().min(0).max(2000),bodyDigest:WorkbenchDraftHashSchema}).nullable(),
  nextActions:z.array(z.enum(['read_receipt','continue_request','apply_server','keep_local','export_pending','discard_local'])).max(6),
  createdAt:z.iso.datetime({precision:3})
});
export type WorkbenchLayoutRecoverySummary=z.infer<typeof WorkbenchLayoutRecoverySummarySchema>;
