import {z} from 'zod';
import {StableId,RevisionRef} from './schema';
import {IntakeIdSchema} from './trend-intake';
import {WorkbenchActionReceiptSchema} from './workbench';

export const OUTLINE_PRODUCTION_BYTES=32768;
const NativeId=StableId.refine(value=>value.length===26),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export const OutlineProductionQuerySchema=z.strictObject({expectedRunId:IntakeIdSchema,expectedApplicationId:IntakeIdSchema,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision});
export type OutlineProductionQuery=z.infer<typeof OutlineProductionQuerySchema>;
export const OutlineProductionSourceSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,
  candidateId:NativeId,applicationId:IntakeIdSchema,nativeProjectId:NativeId,packageId:NativeId,snapshotRevision:Revision,writeVersion:Revision,
  run:z.strictObject({id:IntakeIdSchema,digest:Hash,candidateDigest:Hash,reviewDigest:Hash}),adoption:WorkbenchActionReceiptSchema.shape.adoption.unwrap(),
  outline:z.strictObject({plan:RevisionRef,sourceDigest:Hash}),plannedEpisodes:z.array(z.strictObject({id:NativeId,version:Revision,number:z.int().min(1).max(100),episodePlan:RevisionRef})).min(1).max(100),
  observation:z.literal('snapshot_at_read'),sourceStatus:z.literal('adopted_native_outline'),readOnly:z.literal(true),handoffDigest:Hash,
}).refine(value=>value.adoption.change_set_id===value.candidateId&&value.adoption.scope.kind==='project'&&value.adoption.scope.id===value.nativeProjectId&&value.adoption.to_revision===value.adoption.from_revision+1&&value.adoption.to_revision<=value.snapshotRevision
  &&value.plannedEpisodes.every((row,index)=>row.number===index+1)&&new Set(value.plannedEpisodes.map(row=>row.id)).size===value.plannedEpisodes.length&&new Set(value.plannedEpisodes.map(row=>row.episodePlan.id)).size===value.plannedEpisodes.length);
export type OutlineProductionSource=z.infer<typeof OutlineProductionSourceSchema>;
