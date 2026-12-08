import {WorkbenchCandidateDetailSchema,WorkbenchStateSchema} from '@camery/ir/workbench';
import {SharedCandidateDetailSchema,SharedCandidateEvidencePageSchema,SHARED_CANDIDATE_ENVELOPE_BYTES} from '@camery/ir/shared-candidates';
import {DirectorPlanSchema,DIRECTOR_PLAN_BYTES} from '@camery/ir/director-plan';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {captureDirectorReadbackAddress,type DirectorReadbackTarget} from './director-plan-readback.js';
import {screenplayPreparationHash} from './screenplay-prepare-pending.js';

/** Bind a rediscovered adopted candidate to its actual full native body, without reconstructing a missing author command. */
export async function captureDirectorCatalogReadback(scope:DirectorReadbackTarget['scope'],headInput:unknown,detailInput:unknown,evidenceInput:unknown,input:unknown){
  try{
    const head=WorkbenchStateSchema.parse(snapshotJson(headInput,32768,128)),detail=SharedCandidateDetailSchema.parse(snapshotJson(detailInput,SHARED_CANDIDATE_ENVELOPE_BYTES,65536)),evidence=SharedCandidateEvidencePageSchema.parse(snapshotJson(evidenceInput,SHARED_CANDIDATE_ENVELOPE_BYTES,65536)),actual=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536));
    if(head.projectKey!==scope.projectId||head.schemaVersion!=='0.9.0-draft'||detail.projectKey!==scope.projectId||detail.projectId!==head.projectId||detail.snapshotRevision!==head.snapshotRevision||detail.writeVersion!==head.writeVersion||detail.source.kind!=='manual'||!detail.managed||detail.status!=='adopted'||!detail.applicationId||detail.counts.operations!==1||detail.counts.differences!==1)throw new ApiError('BAD_RESPONSE');
    if(evidence.section!=='differences'||evidence.projectKey!==scope.projectId||evidence.projectId!==head.projectId||evidence.snapshotRevision!==head.snapshotRevision||evidence.writeVersion!==head.writeVersion||evidence.sourceKind!=='manual'||evidence.candidateId!==detail.candidateId||evidence.total!==1||evidence.items.length!==1||evidence.nextCursor!==null)throw new ApiError('BAD_RESPONSE');
    if(actual.projectKey!==scope.projectId||!actual.managed||actual.source.kind!=='manual'||actual.status!=='adopted'||actual.candidateId!==detail.candidateId||actual.applicationId!==detail.applicationId||actual.authorId!==detail.authorId||actual.authorKey!==detail.authorKey||actual.baseRevision!==detail.baseRevision||actual.baseWriteVersion!==detail.baseWriteVersion||actual.snapshotRevision!==head.snapshotRevision||actual.writeVersion!==head.writeVersion||actual.scope.kind!=='project'||actual.scope.id!==head.projectId||actual.differences.length!==1||actual.operations?.length!==1)throw new ApiError('BAD_RESPONSE');
    const row=evidence.items[0]!,difference=actual.differences[0]!,operation=actual.operations[0]!;
    if(row.collection!=='director_plans'||row.kind==='remove'||difference.collection!==row.collection||difference.id!==row.id||difference.kind!==row.kind||operation.collection!==row.collection||operation.target!==row.id||(row.kind==='add'?operation.kind!=='add':!['replace','update'].includes(operation.kind)))throw new ApiError('BAD_RESPONSE');
    // References describe canonical complete bytes. Neither inline previews nor a neighboring comparison may supply this address.
    for(const side of ['before','after'] as const){
      const reference=row[side],body=difference[side];if(reference===null){if(body!==null)throw new ApiError('BAD_RESPONSE');continue;}
      if(body===null)throw new ApiError('BAD_RESPONSE');
      const canonical=JSON.stringify(body,(_key:string,value:unknown)=>value!==null&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0)):value);
      if(new TextEncoder().encode(canonical).byteLength!==reference.byteLength||await screenplayPreparationHash(body)!==reference.digest||reference.encoding==='inline'&&!jsonEqual(body,reference.value))throw new ApiError('BAD_RESPONSE');
    }
    const plan=DirectorPlanSchema.parse(snapshotJson(difference.after,DIRECTOR_PLAN_BYTES,65536)),before=difference.before===null?null:DirectorPlanSchema.parse(snapshotJson(difference.before,DIRECTOR_PLAN_BYTES,65536));
    // An adopted statement-only revision may deliberately retain an earlier source basis; readback must not force a rebase.
    if(plan.id!==row.id||plan.basedOn.projectId!==head.projectId||plan.basedOn.snapshotRevision>actual.baseRevision||actual.baseWriteVersion===null||actual.baseWriteVersion>=actual.writeVersion||(row.kind==='add'?before!==null||plan.version!==1:before===null||before.id!==plan.id||before.version>=Number.MAX_SAFE_INTEGER||plan.version!==before.version+1||before.basedOn.projectId!==plan.basedOn.projectId||before.basedOn.packageId!==plan.basedOn.packageId||before.basedOn.scene.id!==plan.basedOn.scene.id))throw new ApiError('BAD_RESPONSE');
    return captureDirectorReadbackAddress({scope,nativeProjectId:head.projectId,sceneId:plan.basedOn.scene.id,candidateId:actual.candidateId,applicationId:actual.applicationId,plan,observedSnapshotRevision:actual.snapshotRevision,observedWriteVersion:actual.writeVersion});
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
