import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import type {StoredVersionState} from '@camery/versioning/node';
import {historicalIds} from '@camery/versioning';
import {WorkbenchDraftError} from '../workbench/draft-data.js';

type Shot=ReturnType<typeof NativeShotSchema.parse>;
const key=(row:{id:string;version:number})=>row.id+'/'+row.version;
function targets(draft:WorkbenchDraft){if(draft.kind!=='content')throw new WorkbenchDraftError('INVALID_INPUT','content draft targets');const b=draft.body;if(b.kind==='shot_fields')return [...b.edits.map(row=>row.shot),...(b.form?[b.form.shot]:[])];const f=b.form;return f.kind==='split'?[f.target]:[f.start,...(f.end?[f.end]:[]),...(f.template?[f.template]:[])];}
function matchTargets(draft:WorkbenchDraft,shots:Map<string,Shot>){
  const c=draft.contextRef,b=draft.body;for(const pin of targets(draft)){const shot=shots.get(key(pin));if(!shot||shot.rendition_id!==c.rendition.id||c.scope.kind==='scene'&&shot.scene_id!==c.scope.id)throw new WorkbenchDraftError('INVALID_INPUT','draft shot must belong to the original selected range');}
  if(b.kind==='shot_structure'&&b.form.kind==='merge'){const start=shots.get(key(b.form.start))!;for(const pin of targets(draft))if(shots.get(key(pin))!.scene_id!==start.scene_id)throw new WorkbenchDraftError('INVALID_INPUT','merge raw selections must stay in the original scene');}
}
/** New drafts bind one actual complete current projection. No caller-supplied package becomes a source. */
export function assertNewWorkbenchDraftSource(draft:WorkbenchDraft,projection:StoryboardWorkbench){
  const b=draft.base,c=draft.contextRef,q=projection.rhythm.query,s=projection.rhythm.source;
  if(s.projectKey!==draft.ownerScope.projectId||s.projectId!==b.projectId||s.packageId!==b.packageId||s.snapshotRevision!==b.snapshotRevision||s.writeVersion!==b.writeVersion||projection.digest!==b.projectionDigest||q.timing!==b.timing||!jsonEqual(c.episode,q.episode)||!jsonEqual(c.rendition,q.rendition)||c.scope.kind==='scene'&&!s.scenes.some(row=>row.id===c.scope.id))throw new WorkbenchDraftError('DRAFT_CONFLICT','complete original workbench source');
  const pins=new Set(projection.readSet.map(key));if(pins.size!==draft.baseRevisions.length||draft.baseRevisions.some(row=>!pins.has(key(row))))throw new WorkbenchDraftError('INVALID_INPUT','complete workbench read set');
  matchTargets(draft,new Map(s.shots.map(row=>[key(row),row])));
}
/** New part IDs must not revive a retired native identity outside the visible selected projection. */
export function assertNewWorkbenchDraftStructureIds(draft:WorkbenchDraft,stored:StoredVersionState){if(draft.body.kind!=='shot_structure')return;const form=draft.body.form,parts=form.kind==='split'?form.parts:[form.into],occupied=historicalIds(stored.state);if(parts.some(part=>occupied.has(part.id)))throw new WorkbenchDraftError('DRAFT_CONFLICT','new structure part identity already exists in native history');}
/** A previously proved immutable baseline may be saved after adoption elsewhere. Read exact owned bodies, never synthesize a package. */
export function assertExistingWorkbenchDraftSource(draft:WorkbenchDraft,stored:StoredVersionState){
  if(stored.state.head.project.id!==draft.base.projectId||stored.state.head.package_id!==draft.base.packageId||stored.state.head.revision.number<draft.base.snapshotRevision)throw new WorkbenchDraftError('DRAFT_CONFLICT','original native draft baseline unavailable');
  const wanted=new Set(targets(draft).map(key)),shots=new Map<string,Shot>();
  for(const row of stored.state.revisions)if(row.collection==='shots'&&row.value!==null&&row.snapshot_revision<=draft.base.snapshotRevision&&wanted.has(row.object_id+'/'+row.version)){
    const shot=NativeShotSchema.safeParse(row.value);if(!shot.success||shot.data.id!==row.object_id||shot.data.version!==row.version)throw new WorkbenchDraftError('STORAGE_FAILED','original owned shot history');const before=shots.get(key(shot.data));if(before&&!jsonEqual(before,shot.data))throw new WorkbenchDraftError('STORAGE_FAILED','contradictory original shot history');shots.set(key(shot.data),shot.data);
  }
  matchTargets(draft,shots);
}
