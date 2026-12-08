import {z} from 'zod';
import {BlockingPlanSchema,BLOCKING_PLAN_BYTES} from '@camery/ir/blocking-plan';
import {WorkbenchStateSchema,WorkbenchObjectHistorySchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {captureBlockingCandidate,type BlockingNativePending} from './blocking-plan-pending.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import type {BlockingFormalView} from './blocking-plan-read.js';

const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Target=z.strictObject({scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),nativeProjectId:BlockingPlanSchema.shape.id,sceneId:BlockingPlanSchema.shape.id,candidateId:BlockingPlanSchema.shape.id,applicationId:Key,plan:BlockingPlanSchema,observedSnapshotRevision:WorkbenchStateSchema.shape.snapshotRevision,observedWriteVersion:WorkbenchStateSchema.shape.writeVersion})
  .refine(value=>value.plan.basedOn.projectId===value.nativeProjectId&&value.plan.basedOn.scene.id===value.sceneId&&value.observedSnapshotRevision>value.plan.basedOn.snapshotRevision);
export type BlockingReadbackTarget=z.infer<typeof Target>;
export type BlockingReadbackResult='same_version'|'later_version'|'different_identity'|'not_current';
/** An address retains the original receipt's complete version; it is not a formal read by itself. */
export function captureBlockingReadbackAddress(input:unknown):BlockingReadbackTarget{
  try{const value=Target.parse(snapshotJson(input,BLOCKING_PLAN_BYTES+8192,65536));snapshotJson(value.plan,BLOCKING_PLAN_BYTES,65536);freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('BAD_RESPONSE');}
}
export function captureBlockingReadbackTarget(entry:BlockingNativePending,input:WorkbenchCandidateDetail):BlockingReadbackTarget{
  const actual=captureBlockingCandidate(input,entry);
  if(actual.status!=='adopted'||actual.authorId!==entry.actorId||actual.authorKey!==entry.scope.userId)throw new ApiError('BAD_RESPONSE');
  return captureBlockingReadbackAddress({scope:entry.scope,nativeProjectId:entry.command.expectedProjectId,sceneId:entry.command.scene.id,candidateId:actual.candidateId,applicationId:entry.command.applicationId,plan:actual.differences[0]?.after,observedSnapshotRevision:actual.snapshotRevision,observedWriteVersion:actual.writeVersion});
}

/** Current formal content is read independently; a later version must not stand in for the original adoption. */
export function blockingReadbackResult(target:BlockingReadbackTarget,view:BlockingFormalView):BlockingReadbackResult{
  if(view.head.projectKey!==target.scope.projectId||view.head.projectId!==target.nativeProjectId||view.sceneId!==target.sceneId||view.head.snapshotRevision<target.observedSnapshotRevision||view.head.writeVersion<target.observedWriteVersion||view.plan&&view.plan.basedOn.packageId!==target.plan.basedOn.packageId)throw new ApiError('BAD_RESPONSE');
  if(!view.plan)return 'not_current';
  if(view.plan.id!==target.plan.id)return 'different_identity';
  if(view.plan.version===target.plan.version){if(!jsonEqual(view.plan,target.plan))throw new ApiError('BAD_RESPONSE');return 'same_version';}
  if(view.plan.version>target.plan.version)return 'later_version';
  throw new ApiError('BAD_RESPONSE');
}

/** Exact immutable history is read independently of the current scene, root, director, and active layout. */
export function captureBlockingAdoptedHistory(headInput:unknown,targetInput:BlockingReadbackTarget,input:unknown){
  try{
    const target=captureBlockingReadbackAddress(targetInput),head=WorkbenchStateSchema.parse(snapshotJson(headInput,32768,128));
    if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
    if(head.projectKey!==target.scope.projectId||head.projectId!==target.nativeProjectId||head.snapshotRevision<target.observedSnapshotRevision||head.writeVersion<target.observedWriteVersion)throw new ApiError('BAD_RESPONSE');
    const history=WorkbenchObjectHistorySchema.parse(snapshotJson(input,983040,65536)),record=history.items[0];
    if(history.projectKey!==head.projectKey||history.projectId!==head.projectId||history.snapshotRevision!==head.snapshotRevision||history.writeVersion!==head.writeVersion||history.collection!=='blocking_plans'||history.objectId!==target.plan.id||history.nextCursor!==null||history.items.length!==1||!record||record.deleted||record.ref.collection!=='blocking_plans'||record.ref.id!==target.plan.id||record.ref.version!==target.plan.version||record.parentVersion!==(target.plan.version===1?null:target.plan.version-1)||record.changeId!==target.candidateId||record.snapshotRevision<=target.plan.basedOn.snapshotRevision||record.snapshotRevision>target.observedSnapshotRevision)throw new ApiError('BAD_RESPONSE');
    const plan=BlockingPlanSchema.parse(snapshotJson(record.value,BLOCKING_PLAN_BYTES,65536));if(!jsonEqual(plan,target.plan))throw new ApiError('BAD_RESPONSE');
    const value={head,target,record,plan};freezeScreenplayPreparation(value);return value;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
