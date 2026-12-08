import type {GenerationTaskSnapshot} from '@camery/ir/generation-tasks';
import {ApiError} from '../../api.js';
import {screenplayPreparationHash} from '../../screenplay-prepare-pending.js';
import {jsonEqual} from '@camery/ir/storyboard-native-match';

export async function checkGenerationResourceEvidence(value:GenerationTaskSnapshot){
  const evidence=value.resourceEvidence;if(!evidence)return;const {permit,settlement}=evidence,{job,scope,budget,progress}=value;
  if(settlement.state==='not_recorded'){if(budget.state!=='not_recorded')throw new ApiError('BAD_RESPONSE');}
  else if(settlement.state==='held'){if(budget.state!=='held')throw new ApiError('BAD_RESPONSE');}
  else{
    if(budget.state!=='settled'||String(settlement.actual.costMicros)!==budget.actualMicros||settlement.digest!==await screenplayPreparationHash({tenantId:scope.tenantId,projectId:scope.projectId,taskId:job.plannedTaskId,allocationId:budget.allocationId,actorId:settlement.actorId,receiptId:settlement.receiptId,reference:settlement.reference,actual:settlement.actual}))throw new ApiError('BAD_RESPONSE');
    if(settlement.kind==='confirmed_not_sent_zero'&&(settlement.actual.steps!==0||settlement.actual.tokens!==0||settlement.actual.costMicros!==0||settlement.receiptId!=='generation-zero-'+job.generationId||!/^[a-f0-9]{64}$(?![\s\S])/.test(settlement.reference)||progress&&!['not_sent','rejected'].includes(progress.state)))throw new ApiError('BAD_RESPONSE');
  }
  if(permit.state==='not_recorded')return;
  if(permit.connectionId!==value.preparation.command.connection.connectionId||permit.bindingDigest!==await screenplayPreparationHash(value.preparation.command.connection))throw new ApiError('BAD_RESPONSE');
  if(permit.state==='held'){const expected=progress?.state==='unknown'||progress?.state==='sending'?'unknown_remote':progress?.state==='submitted'?'active_remote':progress?'awaiting_cleanup':'before_remote';if(permit.reason!==expected)throw new ApiError('BAD_RESPONSE');}
  else if(permit.proofKind==='terminal_progress'){if(!progress||!['not_sent','rejected','remote_succeeded','remote_failed'].includes(progress.state)||permit.releaseDigest!==await screenplayPreparationHash(progress))throw new ApiError('BAD_RESPONSE');}
  else if(permit.proofKind==='zero_settlement'&&(settlement.state!=='settled'||settlement.kind!=='confirmed_not_sent_zero'||permit.releaseDigest!==settlement.reference))throw new ApiError('BAD_RESPONSE');
}
export function assertResourceEvidenceContinues(old:GenerationTaskSnapshot,next:GenerationTaskSnapshot){
  const before=old.resourceEvidence,after=next.resourceEvidence;if(!before)return;if(!after)throw new ApiError('BAD_RESPONSE');
  if(before.permit.state!=='not_recorded'){
    if(after.permit.state==='not_recorded'||before.permit.connectionId!==after.permit.connectionId||before.permit.bindingDigest!==after.permit.bindingDigest||before.permit.maximumConcurrentJobs!==after.permit.maximumConcurrentJobs)throw new ApiError('BAD_RESPONSE');
    if(before.permit.state==='released'&&(after.permit.state!=='released'||before.permit.releaseDigest!==after.permit.releaseDigest))throw new ApiError('BAD_RESPONSE');
  }
  if(before.settlement.state==='settled'&&(after.settlement.state!=='settled'||before.settlement.actorId!==after.settlement.actorId||before.settlement.receiptId!==after.settlement.receiptId||before.settlement.reference!==after.settlement.reference||before.settlement.digest!==after.settlement.digest||!jsonEqual(before.settlement.actual,after.settlement.actual)))throw new ApiError('BAD_RESPONSE');
}
