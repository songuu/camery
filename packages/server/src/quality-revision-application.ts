import {AccessError,permissionsFor} from '@camery/access';
import {QualityError} from '@camery/script/quality';
import {captureQualityProgress,QualityRevisionReadSchema} from '@camery/script/quality/node';
import {QualityRevisionContextQuerySchema,QualityRevisionContextSchema,QualityRevisionCommandSchema,QualityRevisionReceiptSchema} from '@camery/ir/quality-revision';
import type {QualityRevisionCommand,QualityRevisionContext} from '@camery/ir/quality-revision';
import {QualityLaunchApplication,qualityLaunchNativeSource} from './quality-launch-application.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';

interface Context {subject:unknown;projectId:string}
const hash=(value:unknown)=>projectCommandDigest(value,1048576,'quality revision digest');

/** One explicit second cycle in the original run; never creates a third cycle or schedules model work. */
export class QualityRevisionApplication extends QualityLaunchApplication {
  async revisionContext(input:Context&{command:unknown}){
    const context=this.context(input),query=captureProjectCommand(QualityRevisionContextQuerySchema,input.command,'quality revision context query',32768),options=this.configured(),key={...context.scope,runId:query.runId};
    const progress=captureQualityProgress(key,await options.store.read(key,context.host)),latest=progress.cycles.at(-1)!;
    let reason:QualityRevisionContext['reason']='available';
    if(progress.run.authorId!==context.subject.userId)reason='not_author';
    else if(!permissionsFor(context.subject,context.scope.tenantId,context.scope.projectId).includes('candidate:write'))reason='role_read_only';
    else if(!options.store.readRevision||!options.store.revise)reason='writer_missing';
    else if(!options.revisionsEnabled)reason='writes_disabled';
    else if(progress.cycles.length!==1)reason='cycle_limit';
    else if(!['blocked','revision_required'].includes(progress.state.projection.status))reason='not_revisable';
    return QualityRevisionContextSchema.parse({contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,runId:key.runId,runDigest:progress.run.digest,stateDigest:progress.state.digest,authorId:progress.run.authorId,status:progress.state.projection.status,cycleCount:progress.cycles.length,source:{kind:latest.source.selection.kind,objectId:latest.source.objectId,digest:latest.source.digest,variant:latest.source.selection.variant},canRevise:reason==='available',reason,currentness:'not_checked',readOnly:true});
  }
  private async originalRevision(context:ReturnType<QualityRevisionApplication['context']>,command:QualityRevisionCommand){
    const read=this.configured().store.readRevision;if(!read)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality revision reader unavailable');
    const actual=captureProjectCommand(QualityRevisionReadSchema,await read.call(this.configured().store,{...context.scope,runId:command.runId},{source:qualityLaunchNativeSource(command.source,context.scope),expectedStateDigest:command.expectedStateDigest},context.host),'quality original revision proof',32768);
    if(actual.key.tenantId!==context.scope.tenantId||actual.key.projectId!==context.scope.projectId||actual.key.runId!==command.runId||actual.runDigest!==command.expectedRunDigest||actual.expectedStateDigest!==command.expectedStateDigest||actual.sourceKind!==command.source.kind||actual.sourceVariant!==command.source.variant)throw new ProjectApplicationError('CONFLICT','quality revision original command');
    if(actual.actorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    return QualityRevisionReceiptSchema.parse({contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,runId:command.runId,runDigest:actual.runDigest,commandDigest:hash(command),expectedStateDigest:command.expectedStateDigest,controlDigest:actual.controlDigest,stateDigest:actual.stateDigest,source:{kind:actual.sourceKind,objectId:actual.sourceObjectId,variant:actual.sourceVariant,digest:actual.sourceDigest},actorId:actual.actorId,at:actual.at,cycle:2,initialStatus:actual.initialStatus,sourceStatus:'historical_quality_revision',dispatch:'not_requested',requiresHumanReview:true,mediaQualityVerified:false,legalClearance:false});
  }
  async revisionRecord(input:Context&{command:unknown}){const context=this.context(input),command=captureProjectCommand(QualityRevisionCommandSchema,input.command,'quality original revision command',32768);return this.originalRevision(context,command);}
  async revise(input:Context&{command:unknown}){
    const context=this.context(input,true,true,'quality:revise'),command=captureProjectCommand(QualityRevisionCommandSchema,input.command,'quality second cycle command',32768),options=this.configured();
    try{return await this.originalRevision(context,command);}catch(error){if(!(error instanceof QualityError)||error.code!=='NOT_FOUND')throw error;}
    if(!options.revisionsEnabled||!options.store.revise)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality second cycle disabled');
    const key={...context.scope,runId:command.runId},progress=captureQualityProgress(key,await options.store.read(key,context.host));
    if(progress.run.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    if(progress.run.digest!==command.expectedRunDigest||progress.state.digest!==command.expectedStateDigest)throw new ProjectApplicationError('CONFLICT','quality revision state changed');
    await options.store.revise(key,{source:qualityLaunchNativeSource(command.source,context.scope),expectedStateDigest:command.expectedStateDigest},context.host);
    return this.originalRevision(context,command);
  }
}
