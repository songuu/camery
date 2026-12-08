import type {RhythmNativePrepareCommand} from './rhythm-native-prepare.js';
import type {WorkbenchCandidateDetail} from './workbench.js';
import {RhythmPlanSchema} from './rhythm-plan.js';
import {jsonEqual} from './storyboard-native-match.js';

export function rhythmCandidateMatches(command:RhythmNativePrepareCommand,value:WorkbenchCandidateDetail):boolean{
  const operation=value.operations?.[0];if(!value.managed||value.source.kind!=='manual'||value.applicationId!==command.applicationId||value.baseRevision!==command.expectedSnapshotRevision||value.baseWriteVersion!==command.expectedWriteVersion||value.scope.kind!=='project'||value.scope.id!==command.expectedProjectId||value.operations?.length!==1||operation?.collection!=='rhythm_plans'||operation.target!==command.edit.id||operation.kind!==(command.edit.kind==='create'?'add':'replace'))return false;
  if(!value.differences.length)return value.status!=='candidate'&&value.status!=='adopted';if(value.differences.length!==1)return false;const difference=value.differences[0]!;if(difference.collection!=='rhythm_plans'||difference.id!==command.edit.id||difference.kind!==(command.edit.kind==='create'?'add':'replace'))return false;
  const parsed=RhythmPlanSchema.safeParse(difference.after);if(!parsed.success)return false;const after=parsed.data,b=after.basedOn;
  if(after.id!==command.edit.id||after.version!==(command.edit.kind==='create'?1:command.edit.expectedVersion+1)||b.projectId!==command.expectedProjectId||b.snapshotRevision!==command.expectedSnapshotRevision||b.timing!==command.timing||!jsonEqual(b.episode,command.episode)||!jsonEqual(b.rendition,command.rendition)||!jsonEqual(after.markers,command.edit.markers))return false;
  return command.edit.kind==='create'?difference.before===null:difference.before?.['id']===command.edit.id&&difference.before['version']===command.edit.expectedVersion;
}
