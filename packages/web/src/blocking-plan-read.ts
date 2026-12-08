import {BlockingPlanSchema,BLOCKING_PLAN_BYTES,type BlockingPlan} from '@camery/ir/blocking-plan';
import {WorkbenchStateSchema,WorkbenchSnapshotSchema,type WorkbenchState} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export interface BlockingFormalView{head:WorkbenchState;sceneId:string;plan:BlockingPlan|null}
/** An actual owned current snapshot may retain old source pins. Reading it never silently rebases that layout. */
export function captureBlockingFormalView(headInput:unknown,sceneId:string,input:unknown):BlockingFormalView{
  try{
    const head=WorkbenchStateSchema.parse(snapshotJson(headInput,32768,128));if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
    const snapshot=WorkbenchSnapshotSchema.parse(snapshotJson(input,1048576,65536));
    if(snapshot.projectKey!==head.projectKey||snapshot.projectId!==head.projectId||snapshot.snapshotRevision!==head.snapshotRevision||snapshot.writeVersion!==head.writeVersion||snapshot.schemaVersion!==head.schemaVersion||snapshot.scope.kind!=='scene'||snapshot.scope.id!==sceneId||snapshot.renditionId!==null||snapshot.nextCursor!==null||snapshot.rows.length>1||snapshot.rows.some(row=>row.ref.collection!=='blocking_plans'||row.role!=='owned')||snapshot.counts.length>1||snapshot.counts.some(row=>row.collection!=='blocking_plans'||row.count!==snapshot.rows.length)||(snapshot.counts[0]?.count??0)!==snapshot.rows.length)throw new ApiError('BAD_RESPONSE');
    const row=snapshot.rows[0],plan=row?BlockingPlanSchema.parse(snapshotJson(row.value,BLOCKING_PLAN_BYTES,65536)):null;
    if(plan&&(plan.id!==row!.ref.id||plan.version!==row!.ref.version||plan.basedOn.projectId!==head.projectId||plan.basedOn.scene.id!==sceneId||plan.basedOn.snapshotRevision>head.snapshotRevision))throw new ApiError('BAD_RESPONSE');
    const value={head,sceneId,plan};freezeScreenplayPreparation(value);return value;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
