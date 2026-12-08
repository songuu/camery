import {BlockingPlanSchema,type BlockingPlan} from './blocking-plan.js';
import type {BlockingNativePrepareCommand} from './blocking-native-prepare.js';
import type {BlockingContext} from './blocking-context.js';
import type {WorkbenchCandidateDetail} from './workbench.js';
import {jsonEqual} from './storyboard-native-match.js';

/** Bind the complete reviewed layout, including inherited source and original native identity. */
export function blockingCandidateMatches(command:BlockingNativePrepareCommand,value:WorkbenchCandidateDetail,source?:{context:BlockingContext;originalPlan:BlockingPlan|null}):boolean{
  const edit=command.edit,kind=edit.kind==='create'?'add':'replace',operation=value.operations?.[0];
  if(!value.managed||value.source.kind!=='manual'||value.derivation||value.applicationId!==command.applicationId||value.baseRevision!==command.expectedSnapshotRevision||value.baseWriteVersion!==command.expectedWriteVersion||value.scope.kind!=='project'||value.scope.id!==command.expectedProjectId||value.operations?.length!==1||operation?.collection!=='blocking_plans'||operation.target!==edit.id||operation.kind!==kind)return false;
  if(!value.differences.length)return value.status!=='candidate'&&value.status!=='adopted';
  if(value.differences.length!==1)return false;const difference=value.differences[0]!;
  if(difference.collection!=='blocking_plans'||difference.id!==edit.id||difference.kind!==kind)return false;
  const parsed=BlockingPlanSchema.safeParse(difference.after);if(!parsed.success)return false;const after=parsed.data,b=after.basedOn;
  if(after.id!==edit.id||after.version!==(edit.kind==='create'?1:edit.expectedVersion+1)||!jsonEqual(after.layout,edit.layout)||b.projectId!==command.expectedProjectId||b.snapshotRevision!==command.expectedSnapshotRevision||b.contextDigest!==command.contextDigest||!jsonEqual(b.scene,command.scene)||!jsonEqual(b.director,command.director)||!jsonEqual(b.sceneRoot,command.sceneRoot))return false;
  if(edit.kind==='create'){if(difference.before!==null||source?.originalPlan)return false;}
  else{const before=BlockingPlanSchema.safeParse(difference.before);if(!before.success||before.data.id!==edit.id||before.data.version!==edit.expectedVersion||before.data.basedOn.projectId!==command.expectedProjectId||before.data.basedOn.scene.id!==command.scene.id||source&&!jsonEqual(before.data,source.originalPlan))return false;}
  if(source){const {writeVersion:_writeVersion,packageDigest:_packageDigest,...basis}=source.context.source;if(source.context.digest!==command.contextDigest||!jsonEqual(b,{...basis,contextDigest:source.context.digest}))return false;}
  return true;
}
