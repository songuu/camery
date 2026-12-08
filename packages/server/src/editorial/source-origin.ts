import type {ScreenplaySelection} from '@camery/compliance/node';
import type {QualitySourceSelection} from '@camery/script/quality/node';
import type {QualityLaunchSource,QualityLaunchSourceQuery} from '@camery/ir/quality-launch';
import type {EditorialNativeOrigin} from '@camery/ir/editorial-review';

/** Stored selection observations aid history matching; launch authority still requires replaying the actual source stores. */
export function editorialSourceOrigin(input:QualitySourceSelection|ScreenplaySelection,episodeId?:string):{origin:QualityLaunchSourceQuery;recordSelection:QualityLaunchSource;nativeOrigin?:EditorialNativeOrigin|null}{
  const selection='kind' in input?input:{...input,kind:'screenplay' as const};
  const recordSelection:QualityLaunchSource=selection.kind==='outline'
    ?{kind:'outline',runId:selection.key.runId,variant:selection.variant,expectedRunDigest:selection.expectedRunDigest,expectedCandidateDigest:selection.expectedCandidateDigest,expectedReviewDigest:selection.expectedReviewDigest}
    :{kind:'screenplay',candidateId:selection.key.candidateId,variant:selection.variant,expectedPreparationDigest:selection.expectedPreparationDigest,expectedReviewDigest:selection.expectedReviewDigest};
  const finalization='kind' in input?(input.kind==='screenplay'?input.finalization:null):input.finalization;
  const nativeOrigin:EditorialNativeOrigin|null=finalization?{target:finalization.target,changeId:finalization.changeId,receiptDigest:finalization.expectedReceiptDigest,...(episodeId?{episodeId}:{}),sourceStatus:'historical_native_selection',readOnly:true}:null;
  return {origin:{kind:recordSelection.kind,objectId:recordSelection.kind==='outline'?recordSelection.runId:recordSelection.candidateId,variant:recordSelection.variant},recordSelection,nativeOrigin};
}
