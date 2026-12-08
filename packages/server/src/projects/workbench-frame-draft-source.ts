import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import type {ShotFrameContext} from '@camery/ir/shot-frame-context';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {StoredVersionState} from '@camery/versioning/node';
import {WorkbenchDraftError} from '../workbench/draft-data.js';

const key=(pin:{id:string;version:number})=>pin.id+'/'+pin.version;
/** First save proves one actual complete frame context plus its exact episode/video pins, never a fabricated projection. */
export function assertNewFrameDraftSource(draft:WorkbenchDraft,context:ShotFrameContext,stored:StoredVersionState){
  if(draft.kind!=='generation')throw new WorkbenchDraftError('INVALID_INPUT','frame draft kind');
  const b=draft.base,c=draft.contextRef,s=context.source,head=stored.state.head;if(head.schema_version!=='0.9.0-draft')throw new WorkbenchDraftError('DRAFT_CONFLICT','native frame draft schema');const rendition=head.renditions.find(row=>row.id===context.shot.rendition_id);
  if(!rendition||rendition.kind!=='video'||context.projectKey!==draft.ownerScope.projectId||s.projectId!==b.projectId||s.packageId!==b.packageId||s.snapshotRevision!==b.snapshotRevision||s.writeVersion!==b.writeVersion||context.digest!==b.projectionDigest||b.timing!=='planned'||!jsonEqual(c.episode,context.director.basedOn.episode)||c.rendition.id!==rendition.id||c.rendition.version!==rendition.version||c.scope.kind==='scene'&&c.scope.id!==context.shot.scene_id)throw new WorkbenchDraftError('DRAFT_CONFLICT','complete original frame draft source');
  const expected=new Set([...s.readSet,{id:rendition.id,version:rendition.version}].map(key));
  if(expected.size!==draft.baseRevisions.length||draft.baseRevisions.some(pin=>!expected.has(key(pin))))throw new WorkbenchDraftError('INVALID_INPUT','complete frame source and video read set');
  const source=draft.body.source;if(!jsonEqual(source.shot,{id:context.shot.id,version:context.shot.version})||!jsonEqual(source.style,context.styleRoot?{id:context.styleRoot.id,version:context.styleRoot.version}:null)||!jsonEqual(source.props,context.propRoots.map(({id,version})=>({id,version}))))throw new WorkbenchDraftError('INVALID_INPUT','exact frame text selectors');
}

/** An already-proved baseline remains editable as a private raw draft after unrelated or later formal revisions. */
export function assertExistingFrameDraftSource(draft:WorkbenchDraft,stored:StoredVersionState){
  if(draft.kind!=='generation')throw new WorkbenchDraftError('INVALID_INPUT','frame draft kind');const head=stored.state.head,pin=draft.body.source.shot;
  if(head.project.id!==draft.base.projectId||head.package_id!==draft.base.packageId||head.revision.number<draft.base.snapshotRevision||stored.writeVersion<draft.base.writeVersion)throw new WorkbenchDraftError('DRAFT_CONFLICT','original frame draft native source unavailable');
  const candidates=stored.state.revisions.filter(row=>row.collection==='shots'&&row.object_id===pin.id&&row.version===pin.version&&row.value!==null&&row.snapshot_revision<=draft.base.snapshotRevision);
  if(!candidates.length)throw new WorkbenchDraftError('DRAFT_CONFLICT','original owned frame shot unavailable');let original:ReturnType<typeof NativeShotSchema.parse>|null=null;
  for(const row of candidates){const parsed=NativeShotSchema.safeParse(row.value);if(!parsed.success||key(parsed.data)!==key(pin)||original&&!jsonEqual(original,parsed.data))throw new WorkbenchDraftError('STORAGE_FAILED','original frame shot history');original=parsed.data;}
  if(!original||original.rendition_id!==draft.contextRef.rendition.id||draft.contextRef.scope.kind==='scene'&&original.scene_id!==draft.contextRef.scope.id)throw new WorkbenchDraftError('INVALID_INPUT','original frame shot range');
}
