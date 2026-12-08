import {z} from 'zod';
import {authorize,parseIdentity,type SessionIdentity} from '@camery/access';
import {StableId} from '@camery/ir';
import {WorkbenchCompensationPreviewCommandSchema,WorkbenchCompensationPreviewSchema,WORKBENCH_COMPENSATION_BYTES} from '@camery/ir/workbench-compensation';
import {previewShotFieldCompensation,selectedCompensationEdits,submitChangeSet} from '@camery/versioning';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {prepareCompensationRequest} from './compensation-change.js';

const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export type WorkbenchCompensationOptions=Pick<ProjectApplicationOptions,'tenantId'|'identities'|'versions'|'newId'>;
/** Server-owned history/current-value computation. This application exposes only a read-only preview, not an undo mutation. */
export class WorkbenchCompensationApplication{
  constructor(private readonly tenantId:string,private readonly options?:WorkbenchCompensationOptions){if(options&&options.tenantId!==tenantId)throw new ProjectApplicationError('INVALID_INPUT','compensation host tenant');}
  async preview(input:{subject:SessionIdentity;projectId:string;candidateId:string;command:unknown}){
    const subject=parseIdentity(input.subject),projectId=captureProjectCommand(Key,input.projectId,'compensation project',1024),originalChangeId=captureProjectCommand(StableId,input.candidateId,'compensation original change',1024),command=captureProjectCommand(WorkbenchCompensationPreviewCommandSchema,input.command,'compensation preview command',65536);
    authorize(subject,this.tenantId,projectId,'project:read');authorize(subject,this.tenantId,projectId,'candidate:write');
    if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','compensation project host unavailable');const options=this.options;
    const bound=await options.identities.resolve({tenantId:this.tenantId,projectId,kind:'user',key:subject.userId});
    if(bound.scope.tenantId!==this.tenantId||bound.scope.projectId!==projectId||bound.principal.kind!=='user'||bound.versionKey.projectId!==command.expectedProjectId)throw new ProjectApplicationError('CONFLICT','compensation actual human/project binding');
    const stored=await options.versions.read(bound.versionKey);if(!stored)throw new ProjectApplicationError('NOT_FOUND','compensation native project');
    if(stored.state.head.project.id!==command.expectedProjectId||stored.state.head.revision.number!==command.expectedSnapshotRevision||stored.writeVersion!==command.expectedWriteVersion)throw new ProjectApplicationError('CONFLICT','compensation exact current dual versions');
    const plan=captureProjectCommand(WorkbenchCompensationPreviewSchema.shape.plan,previewShotFieldCompensation(stored.state,originalChangeId,stored.writeVersion),'compensation complete original field plan',WORKBENCH_COMPENSATION_BYTES),planDigest=projectCommandDigest(plan,WORKBENCH_COMPENSATION_BYTES,'compensation original/current plan digest');
    let selection:z.infer<typeof WorkbenchCompensationPreviewSchema>['selection']=null;
    if(command.selection){
      if(command.selection.planDigest!==planDigest)throw new ProjectApplicationError('CONFLICT','compensation plan changed; preview again');
      const selected=selectedCompensationEdits(plan,command.selection.itemIds);
      const request=prepareCompensationRequest(stored,selected.edits,bound.principal.id,options.newId);
      // Original request IDs are not created here. Ephemeral preview IDs never enter the plan digest, native store or an execution ledger.
      const result=submitChangeSet(stored.state,request);if(result.status==='adopted')throw new ProjectApplicationError('STORAGE_FAILED','compensation preview cannot adopt');
      selection={...selected,status:result.status,issues:result.issues,warnings:result.warnings};
    }
    return captureProjectCommand(WorkbenchCompensationPreviewSchema,{contractVersion:1,projectKey:projectId,projectId:bound.versionKey.projectId,originalChangeId,planDigest,plan,selection},'compensation complete preview response',WORKBENCH_COMPENSATION_BYTES);
  }
}
