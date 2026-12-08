import {applyShotRevisionFields,type ShotRevisionCommand} from './shot-revision.js';
import {NativeShotSchema} from './anchor-native-schema.js';
import type {WorkbenchCandidateDetail} from './workbench.js';
import {jsonEqual} from './storyboard-native-match.js';

export function shotRevisionCandidateMatches(command:ShotRevisionCommand,value:WorkbenchCandidateDetail){
  const operations=value.operations;if(!value.managed||value.source.kind!=='manual'||value.applicationId!==command.applicationId||value.baseRevision!==command.expectedSnapshotRevision||value.baseWriteVersion!==command.expectedWriteVersion||value.scope.kind!=='project'||value.scope.id!==command.expectedProjectId||!operations||operations.length!==command.edits.length)return false;
  for(const [index,edit] of command.edits.entries()){const op=operations[index];if(op?.kind!=='replace'||op.collection!=='shots'||op.target!==edit.shot.id)return false;}
  if(!value.differences.length)return value.status!=='candidate'&&value.status!=='adopted';if(value.differences.length!==command.edits.length||new Set(value.differences.map(row=>row.id)).size!==command.edits.length)return false;
  return command.edits.every(edit=>{const d=value.differences.find(row=>row.id===edit.shot.id);if(!d||d.collection!=='shots'||d.kind!=='replace')return false;const before=NativeShotSchema.safeParse(d.before),after=NativeShotSchema.safeParse(d.after);return before.success&&after.success&&before.data.id===edit.shot.id&&before.data.version===edit.shot.version&&jsonEqual(after.data,{...applyShotRevisionFields(before.data,edit.fields),version:edit.shot.version+1});});
}
