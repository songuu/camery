import {z} from 'zod';
import {DIRECTOR_PLAN_BYTES,DirectorPlanSchema,type DirectorPlan} from '@camery/ir/director-plan';
import {WorkbenchStateSchema,WorkbenchObjectHistorySchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {captureDirectorCandidate,type DirectorNativePending} from './director-plan-pending.js';
import type {DirectorFormalView} from './director-plan-read.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export interface DirectorReadbackTarget{
  scope:DirectorNativePending['scope'];nativeProjectId:string;sceneId:string;
  candidateId:string;applicationId:string;plan:DirectorPlan;
  observedSnapshotRevision:number;observedWriteVersion:number;
}
export type DirectorReadbackResult='same_version'|'later_version'|'different_identity'|'not_current';
export type DirectorReadbackNavigation={target:DirectorReadbackTarget;sequence:number};
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Target=z.strictObject({scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),nativeProjectId:DirectorPlanSchema.shape.id,sceneId:DirectorPlanSchema.shape.id,candidateId:DirectorPlanSchema.shape.id,applicationId:Key,plan:DirectorPlanSchema,observedSnapshotRevision:WorkbenchStateSchema.shape.snapshotRevision,observedWriteVersion:WorkbenchStateSchema.shape.writeVersion})
  .refine(value=>value.plan.basedOn.projectId===value.nativeProjectId&&value.plan.basedOn.scene.id===value.sceneId&&value.observedSnapshotRevision>value.plan.basedOn.snapshotRevision);
/** An immutable readback address, never a substitute for an actual adopted receipt or formal read. */
export function captureDirectorReadbackAddress(input:unknown):DirectorReadbackTarget{
  try{const value=Target.parse(snapshotJson(input,DIRECTOR_PLAN_BYTES+8192,65536));snapshotJson(value.plan,DIRECTOR_PLAN_BYTES,65536);freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('BAD_RESPONSE');}
}

/** Freeze the actual matched adopted response, never the local frozen preview or a navigation hint. */
export function captureDirectorReadbackTarget(entry:DirectorNativePending,input:WorkbenchCandidateDetail):DirectorReadbackTarget{
  const actual=captureDirectorCandidate(input,entry);
  if(actual.status!=='adopted'||actual.authorId!==entry.actorId||actual.authorKey!==entry.scope.userId)throw new ApiError('BAD_RESPONSE');
  const plan=DirectorPlanSchema.safeParse(actual.differences[0]?.after);if(!plan.success)throw new ApiError('BAD_RESPONSE');
  const value={scope:{...entry.scope},nativeProjectId:entry.command.expectedProjectId,sceneId:entry.command.scene.id,candidateId:actual.candidateId,applicationId:entry.command.applicationId,plan:plan.data,observedSnapshotRevision:actual.snapshotRevision,observedWriteVersion:actual.writeVersion};
  return captureDirectorReadbackAddress(value);
}

/** A later adopted version is current formal content, not proof of the original candidate's full body. */
export function directorReadbackResult(target:DirectorReadbackTarget,view:DirectorFormalView):DirectorReadbackResult{
  if(view.head.projectKey!==target.scope.projectId||view.head.projectId!==target.nativeProjectId||view.context.scene.id!==target.sceneId||view.context.source.packageId!==target.plan.basedOn.packageId||view.head.snapshotRevision<target.observedSnapshotRevision||view.head.writeVersion<target.observedWriteVersion)throw new ApiError('BAD_RESPONSE');
  if(!view.plan)return 'not_current';
  if(view.plan.id!==target.plan.id)return 'different_identity';
  if(view.plan.version===target.plan.version){if(!jsonEqual(view.plan,target.plan))throw new ApiError('BAD_RESPONSE');return 'same_version';}
  if(view.plan.version>target.plan.version)return 'later_version';
  throw new ApiError('BAD_RESPONSE');
}

/** Exact owned history remains readable after a later revision or retirement of the current scene/plan. */
export function captureDirectorAdoptedHistory(headInput:unknown,target:DirectorReadbackTarget,input:unknown){
  try{
    const head=WorkbenchStateSchema.parse(snapshotJson(headInput,32768,128));
    if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
    if(head.projectKey!==target.scope.projectId||head.projectId!==target.nativeProjectId||head.snapshotRevision<target.observedSnapshotRevision||head.writeVersion<target.observedWriteVersion)throw new ApiError('BAD_RESPONSE');
    const history=WorkbenchObjectHistorySchema.parse(snapshotJson(input,983040,65536)),record=history.items[0];
    if(history.projectKey!==head.projectKey||history.projectId!==head.projectId||history.snapshotRevision!==head.snapshotRevision||history.writeVersion!==head.writeVersion||history.collection!=='director_plans'||history.objectId!==target.plan.id||history.nextCursor!==null||history.items.length!==1||!record||record.deleted||record.ref.collection!=='director_plans'||record.ref.id!==target.plan.id||record.ref.version!==target.plan.version||record.parentVersion!==(target.plan.version===1?null:target.plan.version-1)||record.changeId!==target.candidateId||record.snapshotRevision<=target.plan.basedOn.snapshotRevision||record.snapshotRevision>target.observedSnapshotRevision)throw new ApiError('BAD_RESPONSE');
    const plan=DirectorPlanSchema.parse(snapshotJson(record.value,DIRECTOR_PLAN_BYTES,65536));if(!jsonEqual(plan,target.plan))throw new ApiError('BAD_RESPONSE');
    const value={head,target,record,plan};freezeScreenplayPreparation(value);return value;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
