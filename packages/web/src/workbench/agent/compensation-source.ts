import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import type {WorkbenchCompensationDraftCreate} from '@camery/ir/workbench-compensation';
import {jsonEqual} from '@camery/ir/storyboard-native-match';

/** Source comparison shared by creation ACK, original receipt recovery and explicit re-reading of the saved draft. */
export function compensationDraftMatchesCreation(draft:WorkbenchDraft,originalChangeId:string,expected:WorkbenchCompensationDraftCreate){
  return draft.kind==='content'&&!!draft.origin&&draft.body.kind==='shot_fields'&&draft.body.form===null&&draft.draftId===expected.draftId&&draft.origin.originalChangeId===originalChangeId&&draft.origin.planDigest===expected.planDigest&&jsonEqual([...draft.origin.itemIds].sort(),[...expected.itemIds].sort())&&draft.base.projectId===expected.expectedProjectId&&draft.base.snapshotRevision===expected.expectedSnapshotRevision&&draft.base.writeVersion===expected.expectedWriteVersion&&draft.base.projectionDigest===expected.projectionDigest&&draft.base.timing===expected.timing&&jsonEqual(draft.contextRef.episode,expected.episode)&&jsonEqual(draft.contextRef.rendition,expected.rendition)&&draft.contextRef.scope.kind==='episode'&&draft.contextRef.scope.id===expected.episode.id&&draft.contextRef.focusObjectId===null;
}
