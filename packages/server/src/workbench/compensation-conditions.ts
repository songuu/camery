import type {ChangeSet} from '@camery/ir';
import type {WorkbenchCompensationOrigin} from '@camery/ir/workbench-compensation-origin';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {previewShotFieldCompensation,selectedCompensationEdits,VersioningError} from '@camery/versioning';
import type {StoredVersionState} from '@camery/versioning/node';
import {prepareCompensationRequest} from './compensation-change.js';

/** The immutable original history and current full objects determine every inverse value; planDigest is an original-baseline receipt, not a freshness grant. */
export function assertCompensationCandidateConditions(stored:StoredVersionState,origin:WorkbenchCompensationOrigin,request:ChangeSet){
  const plan=previewShotFieldCompensation(stored.state,origin.originalChangeId,stored.writeVersion),selected=selectedCompensationEdits(plan,origin.itemIds);
  if(!plan.adoption||request.schema_version!=='0.9.0-draft'||request.author.kind!=='user'||request.id===origin.originalChangeId||request.base_revision<plan.adoption.to_revision||request.base_revision>stored.state.head.revision.number)throw new VersioningError('UNDO_CONDITIONS','/compensation','Candidate does not follow the original adopted history');
  // Reuse IDs only for pure structural comparison; never allocate a replacement request or execute this reconstructed change.
  const ids=[request.id,...request.ops.map(op=>op.op_id)];let index=0;
  const expected=prepareCompensationRequest(stored,selected.edits,request.author.id,()=>{const id=ids[index++];if(id===undefined)throw new VersioningError('UNDO_CONDITIONS','/compensation','Candidate operation count changed');return id;});
  if(index!==ids.length||!jsonEqual(request.base_revisions,expected.base_revisions)||!jsonEqual(request.ops,expected.ops))throw new VersioningError('UNDO_CONDITIONS','/compensation','Current objects, versions, locks or exact inverse fields changed');
  return {plan,selected};
}
