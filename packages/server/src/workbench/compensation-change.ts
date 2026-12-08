import {ChangeSetV09,NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {applyNativeShotFieldValues} from '@camery/ir/native-shot-fields';
import {SHOT_REVISION_CHANGE_BYTES} from '@camery/ir/shot-revision';
import type {WorkbenchCompensationPreview} from '@camery/ir/workbench-compensation';
import type {StoredVersionState} from '@camery/versioning/node';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';

/** Only host-derived edits enter this builder. Human author and native allocation come from the installed project host. */
export function prepareCompensationRequest(stored:StoredVersionState,edits:NonNullable<WorkbenchCompensationPreview['selection']>['edits'],authorId:string,newId:()=>string){
  if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('CONFLICT','compensation native schema');
  const head=stored.state.head;
  return captureProjectCommand(ChangeSetV09,{schema_version:head.schema_version,id:newId(),base_revision:head.revision.number,author:{kind:'user',id:authorId},status:'candidate',base_revisions:edits.map(edit=>edit.shot),ops:edits.map(edit=>{
    const current=NativeShotSchema.parse(head.shots.find(row=>row.id===edit.shot.id));if(current.version!==edit.shot.version)throw new ProjectApplicationError('CONFLICT','compensation exact current shot pin');
    return {op:'replace',op_id:newId(),collection:'shots',target:current.id,value:applyNativeShotFieldValues(current,edit.fields)};
  })},'compensation complete native inverse preview',SHOT_REVISION_CHANGE_BYTES);
}
