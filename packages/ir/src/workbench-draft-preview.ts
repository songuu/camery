import {z} from 'zod';
import {RevisionRef,StableId} from './legacy/v05-schema.js';
import {NativeShotSchema} from './anchor-native-schema.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftRevisionSchema,WorkbenchDraftHashSchema} from './workbench-draft.js';

export const WORKBENCH_DRAFT_PREVIEW_BYTES=983040;
const Revision=RevisionRef.shape.version;
export const WorkbenchDraftPreviewQuerySchema=z.strictObject({expectedDraftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,section:z.enum(['shots','read_set']),cursor:z.string().min(1).max(4096).optional(),limit:z.number().int().min(1).max(20).optional(),structureIds:z.array(StableId).min(1).max(16).refine(ids=>new Set(ids).size===ids.length).optional()});
export type WorkbenchDraftPreviewQuery=z.infer<typeof WorkbenchDraftPreviewQuerySchema>;
export const WorkbenchDraftShotComparisonSchema=z.strictObject({pin:RevisionRef,original:NativeShotSchema,local:NativeShotSchema.nullable(),current:NativeShotSchema.nullable(),hasRawInput:z.boolean()}).refine(row=>row.original.id===row.pin.id&&row.original.version===row.pin.version&&(!row.local||row.local.id===row.pin.id&&row.local.version===row.pin.version)&&(!row.current||row.current.id===row.pin.id));
export type WorkbenchDraftShotComparison=z.infer<typeof WorkbenchDraftShotComparisonSchema>;
const ReadPin=z.strictObject({pin:RevisionRef,collection:z.string().min(1).max(128).nullable(),baselineCurrentVersion:Revision.nullable(),currentVersion:Revision.nullable(),exactPinAvailable:z.boolean(),historicalPin:z.boolean(),changed:z.boolean()}).refine(row=>row.historicalPin===(row.baselineCurrentVersion!==row.pin.version)&&row.changed===(row.baselineCurrentVersion!==row.currentVersion));
export const WorkbenchDraftStructureIdentitySchema=z.strictObject({id:StableId,state:z.enum(['in_native_history','not_in_native_history'])});
const Header={contractVersion:z.literal(1),meaning:z.literal('read_only_saved_draft_comparison'),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,baseline:z.strictObject({snapshotRevision:Revision,writeVersion:Revision}),current:z.strictObject({snapshotRevision:Revision,writeVersion:Revision}),structureIdentities:z.array(WorkbenchDraftStructureIdentitySchema).max(16),mergeRange:z.enum(['not_applicable','incomplete','invalid','unavailable','complete']),total:z.number().int().nonnegative().max(65536),nextCursor:z.string().min(1).max(4096).nullable()};
export const WorkbenchDraftPreviewPageSchema=z.discriminatedUnion('section',[
  z.strictObject({...Header,section:z.literal('shots'),items:z.array(WorkbenchDraftShotComparisonSchema).max(20)}),
  z.strictObject({...Header,section:z.literal('read_set'),items:z.array(ReadPin).max(20)})
]);
export type WorkbenchDraftPreviewPage=z.infer<typeof WorkbenchDraftPreviewPageSchema>;

/** Closed writable fields only. Null current means retired, never a substitute shot. */
export function compareDraftShotFields(row:WorkbenchDraftShotComparison){
  const fields=(shot:z.infer<typeof NativeShotSchema>)=>({display_no:shot.display_no??null,visual_purpose:shot.visual_purpose,action:shot.action,planned_seconds:shot.duration.planned,continuity_break:shot.continuity_break,production_tier:shot.production_tier??null,order_key:shot.order_key});
  const base=fields(row.original),local=row.local?fields(row.local):null,current=row.current?fields(row.current):null;
  return (Object.keys(base) as Array<keyof typeof base>).map(field=>({field,base:base[field],local:local?.[field]??null,current:current?.[field]??null,state:!current?'retired' as const:!local?'no_applied_edit' as const:local[field]===current[field]?'same' as const:local[field]===base[field]?'formal_only' as const:current[field]===base[field]?'local_only' as const:'conflict' as const}));
}
