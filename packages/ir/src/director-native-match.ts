import {DirectorPlanSchema,type DirectorPlan} from './director-plan.js';
import type {DirectorNativePrepareCommand} from './director-native-prepare.js';
import type {DirectorSceneContext} from './director-scene-context.js';
import type {WorkbenchCandidateDetail} from './workbench.js';
import {jsonEqual} from './storyboard-native-match.js';

/** Bind the complete review body to the frozen request; a matching statement alone is insufficient. */
export function directorCandidateMatches(command:DirectorNativePrepareCommand,value:WorkbenchCandidateDetail,source?:{context:DirectorSceneContext;originalPlan:DirectorPlan|null}):boolean{
  const edit=command.edit,kind=edit.kind==='create'?'add':'replace',operation=value.operations?.[0];
  if(!value.managed||value.source.kind!=='manual'||value.derivation||value.applicationId!==command.applicationId||value.baseRevision!==command.expectedSnapshotRevision||value.baseWriteVersion!==command.expectedWriteVersion||value.scope.kind!=='project'||value.scope.id!==command.expectedProjectId||value.operations?.length!==1||operation?.collection!=='director_plans'||operation.target!==edit.id||operation.kind!==kind)return false;
  if(!value.differences.length)return value.status!=='candidate'&&value.status!=='adopted';
  if(value.differences.length!==1)return false;const difference=value.differences[0]!;
  if(difference.collection!=='director_plans'||difference.id!==edit.id||difference.kind!==kind)return false;
  const parsed=DirectorPlanSchema.safeParse(difference.after);if(!parsed.success)return false;const after=parsed.data,b=after.basedOn;
  if(after.id!==edit.id||after.version!==(edit.kind==='create'?1:edit.expectedVersion+1)||!jsonEqual(after.statement,edit.statement)||b.projectId!==command.expectedProjectId||b.snapshotRevision!==command.expectedSnapshotRevision||!jsonEqual(b.scene,command.scene))return false;
  if(edit.kind==='create'){if(difference.before!==null||source?.originalPlan)return false;}
  else{const before=DirectorPlanSchema.safeParse(difference.before);if(!before.success||before.data.id!==edit.id||before.data.version!==edit.expectedVersion||before.data.basedOn.scene.id!==command.scene.id||before.data.basedOn.projectId!==command.expectedProjectId||source&&!jsonEqual(before.data,source.originalPlan))return false;}
  if(source){const {writeVersion:_writeVersion,packageDigest:_packageDigest,...basis}=source.context.source;if(source.context.digest!==command.contextDigest||!jsonEqual(b,basis))return false;}
  return true;
}
