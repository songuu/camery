import type {WorkbenchLayout} from '@camery/ir/workbench-layout';
import type {StoredVersionState} from '@camery/versioning/node';
import {WorkbenchDraftError} from '../workbench/draft-data.js';

/** Layout writes read native membership; they never create a ChangeSet or alter an object version. */
export function assertWorkbenchLayoutSource(layout:WorkbenchLayout,stored:StoredVersionState){
  const head=stored.state.head,context=layout.context;
  if(head.schema_version!=='0.9.0-draft'||head.project.id!==layout.target.projectId||head.revision.number!==layout.sourceSnapshotRevision||stored.writeVersion!==layout.sourceWriteVersion)throw new WorkbenchDraftError('LAYOUT_CONFLICT','current native layout source');
  if(!head.episodes.some(row=>row.id===context.episodeId)||!head.renditions.some(row=>row.id===context.renditionId&&row.kind==='video'))throw new WorkbenchDraftError('INVALID_INPUT','layout episode and video must belong to the actual project');
  const scenes=new Set(head.scenes.filter(row=>row.episode_id===context.episodeId).map(row=>row.id)),shots=new Set(head.shots.filter(row=>row.rendition_id===context.renditionId&&scenes.has(row.scene_id)).map(row=>row.id));
  if(layout.body.nodes.some(node=>!shots.has(node.ref.id)))throw new WorkbenchDraftError('LAYOUT_CONFLICT','layout contains a retired or out-of-range shot; explicitly resolve it before saving');
}
