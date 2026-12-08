import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';
import {WorkbenchScopeSchema} from './workbench.js';
import {ShotRevisionEditSchema} from './shot-revision.js';
import {ShotFieldFormSchema,ShotStructureFormSchema} from './storyboard-edit-form.js';
import {FrameGenerationBodySchema} from './frame-generation-draft.js';
import {WorkbenchDraftKeySchema,WorkbenchDraftHashSchema,WorkbenchDraftRevisionSchema,WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema} from './workbench-author-types.js';
import {NativeShotFieldValuesSchema} from './native-shot-fields.js';
import {WorkbenchCompensationOriginSchema,WorkbenchCompensationDraftHintSchema} from './workbench-compensation-origin.js';
export {WorkbenchDraftKeySchema,WorkbenchDraftHashSchema,WorkbenchDraftRevisionSchema,WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema} from './workbench-author-types.js';

export const WORKBENCH_DRAFT_BODY_BYTES=524288,WORKBENCH_DRAFT_COMMAND_BYTES=1048576,WORKBENCH_DRAFT_RECORD_BYTES=1572864;
export const WORKBENCH_DRAFT_BUDGET_ISSUE='WORKBENCH_DRAFT_BYTE_LIMIT';
export const WorkbenchDraftIdSchema=StableId;
export const WorkbenchDraftCopySourceSchema=z.strictObject({draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema});
export const WorkbenchDraftContextSchema=z.strictObject({scope:WorkbenchScopeSchema,episode:RevisionRef,rendition:RevisionRef,focusObjectId:StableId.nullable()});
export const WorkbenchDraftBaseSchema=z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:RevisionRef.shape.version,writeVersion:RevisionRef.shape.version,projectionDigest:WorkbenchDraftHashSchema,timing:z.enum(['planned','measured_if_available'])});
const ContentBody=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('shot_fields'),edits:z.array(ShotRevisionEditSchema).max(128),form:ShotFieldFormSchema.nullable()}),
  z.strictObject({kind:z.literal('shot_structure'),form:ShotStructureFormSchema})
]).refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=WORKBENCH_DRAFT_BODY_BYTES,{message:WORKBENCH_DRAFT_BUDGET_ISSUE});
export const WorkbenchDraftBodySchema=z.union([ContentBody,FrameGenerationBodySchema]).refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=WORKBENCH_DRAFT_BODY_BYTES,{message:WORKBENCH_DRAFT_BUDGET_ISSUE});
const CompensationBody=z.strictObject({kind:z.literal('shot_fields'),edits:z.array(z.strictObject({shot:RevisionRef,fields:NativeShotFieldValuesSchema})).min(1).max(128),form:z.null()}).refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=WORKBENCH_DRAFT_BODY_BYTES,{message:WORKBENCH_DRAFT_BUDGET_ISSUE});
const Source={contextRef:WorkbenchDraftContextSchema,base:WorkbenchDraftBaseSchema,baseRevisions:z.array(RevisionRef).min(2).max(65536),supersedesDraftId:StableId.optional(),copySource:WorkbenchDraftCopySourceSchema.optional()};
const Content=z.strictObject({kind:z.literal('content'),...Source,body:z.union([ContentBody,CompensationBody]),origin:WorkbenchCompensationOriginSchema.optional()}),Generation=z.strictObject({kind:z.literal('generation'),...Source,body:FrameGenerationBodySchema.refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=WORKBENCH_DRAFT_BODY_BYTES,{message:WORKBENCH_DRAFT_BUDGET_ISSUE})});
function bound(value:z.infer<typeof Content>|z.infer<typeof Generation>){
  // One projection may consume several exact historical versions of the same shared segment or asset.
  const {contextRef:c,base:b}=value,key=(row:{id:string;version:number})=>row.id+'/'+row.version,pins=new Set(value.baseRevisions.map(key)),ids=new Set(value.baseRevisions.map(row=>row.id)),same=(pin:{id:string;version:number})=>pins.has(key(pin));
  if(value.copySource&&value.copySource.draftId!==value.supersedesDraftId)return false;
  if(pins.size!==value.baseRevisions.length||!same(c.episode)||!same(c.rendition)||c.scope.kind==='project'&&c.scope.id!==b.projectId||c.scope.kind==='episode'&&c.scope.id!==c.episode.id||c.scope.kind==='scene'&&!ids.has(c.scope.id)||c.focusObjectId!==null&&!ids.has(c.focusObjectId))return false;
  if(value.kind==='generation'){const source=value.body.source;return b.timing==='planned'&&same(source.shot)&&(!source.style||same(source.style))&&source.props.every(same);}
  if(value.origin){if(value.supersedesDraftId||value.copySource||!CompensationBody.safeParse(value.body).success)return false;}else if(!ContentBody.safeParse(value.body).success)return false;
  const body=value.body;
  if(body.kind==='shot_fields')return new Set(body.edits.map(row=>row.shot.id)).size===body.edits.length&&body.edits.every(row=>same(row.shot))&&(!body.form||same(body.form.shot));
  const f=body.form,parts=f.kind==='split'?f.parts:[f.into];return same(f.kind==='split'?f.target:f.start)&&(f.kind!=='merge'||(!f.end||same(f.end))&&(!f.template||same(f.template)))&&new Set(parts.map(row=>row.id)).size===parts.length&&parts.every(row=>!ids.has(row.id)&&row.id!==b.projectId&&row.id!==b.packageId);
}
const Expected={expectedDraftRevision:WorkbenchDraftRevisionSchema.nullable()};
export const WorkbenchDraftPutSchema=z.discriminatedUnion('kind',[Content.extend(Expected),Generation.extend(Expected)]).refine(bound).refine(value=>new TextEncoder().encode(JSON.stringify(value.body)).byteLength<=WORKBENCH_DRAFT_BODY_BYTES&&new TextEncoder().encode(JSON.stringify(value)).byteLength<=WORKBENCH_DRAFT_COMMAND_BYTES,{message:WORKBENCH_DRAFT_BUDGET_ISSUE});
export type WorkbenchDraftPut=z.infer<typeof WorkbenchDraftPutSchema>;
const Metadata={contractVersion:z.literal(1),draftId:StableId,ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,draftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,createdAt:z.iso.datetime({precision:3}),updatedAt:z.iso.datetime({precision:3}),archivedAt:z.iso.datetime({precision:3}).nullable()};
export const WorkbenchDraftSchema=z.discriminatedUnion('kind',[Content.extend(Metadata),Generation.extend(Metadata)])
  .refine(value=>bound(value)&&new TextEncoder().encode(JSON.stringify(value.body)).byteLength<=WORKBENCH_DRAFT_BODY_BYTES&&value.target.projectId===value.base.projectId&&value.createdAt<=value.updatedAt&&(value.archivedAt===null||value.archivedAt>=value.createdAt&&value.archivedAt<=value.updatedAt)&&value.supersedesDraftId!==value.draftId);
export type WorkbenchDraft=z.infer<typeof WorkbenchDraftSchema>;
export const WorkbenchDraftReceiptSchema=z.strictObject({contractVersion:z.literal(1),operation:z.literal('draft_put'),requestKey:WorkbenchDraftKeySchema,requestDigest:WorkbenchDraftHashSchema,draft:WorkbenchDraftSchema});
export type WorkbenchDraftReceipt=z.infer<typeof WorkbenchDraftReceiptSchema>;
export const WorkbenchDraftReceiptLookupSchema=z.strictObject({operation:z.literal('draft_put'),key:WorkbenchDraftKeySchema,expectedDigest:WorkbenchDraftHashSchema.optional()});
export const WorkbenchDraftReceiptResultSchema=z.discriminatedUnion('state',[
  z.strictObject({contractVersion:z.literal(1),state:z.literal('unresolved'),operation:z.literal('draft_put'),key:WorkbenchDraftKeySchema}),
  z.strictObject({contractVersion:z.literal(1),state:z.literal('confirmed'),receipt:WorkbenchDraftReceiptSchema})
]);
export const WorkbenchDraftListQuerySchema=z.strictObject({kind:z.enum(['content','generation']).optional(),episodeId:StableId.optional(),renditionId:StableId.optional(),includeArchived:z.boolean().optional(),cursor:z.string().min(1).max(4096).optional(),limit:z.coerce.number().int().min(1).max(50).optional()});
export type WorkbenchDraftListQuery=z.infer<typeof WorkbenchDraftListQuerySchema>;
export const WorkbenchDraftSummarySchema=z.strictObject({draftId:StableId,kind:z.enum(['content','generation']),contextRef:WorkbenchDraftContextSchema,draftRevision:WorkbenchDraftRevisionSchema,baseSnapshotRevision:RevisionRef.shape.version,baseWriteVersion:RevisionRef.shape.version,bodyDigest:WorkbenchDraftHashSchema,createdAt:z.iso.datetime({precision:3}),updatedAt:z.iso.datetime({precision:3}),archivedAt:z.iso.datetime({precision:3}).nullable(),supersedesDraftId:StableId.optional(),origin:WorkbenchCompensationDraftHintSchema.optional()});
export const WorkbenchDraftPageSchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,items:z.array(WorkbenchDraftSummarySchema).max(50),nextCursor:z.string().max(4096).nullable()});
export type WorkbenchDraftPage=z.infer<typeof WorkbenchDraftPageSchema>;
