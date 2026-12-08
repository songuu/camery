import {permissionsFor} from '@camery/access';
import {z} from 'zod';
import {QualityError} from '@camery/script/quality';
import {captureQualityProgress,qualityReviewTaskId,QualityRelayListSchema,QualityRelayProofSchema} from '@camery/script/quality/node';
import {QualityRelayContextQuerySchema,QualityRelayContextSchema,QualityRelayPageQuerySchema,QualityRelayPageSchema,QualityRelayCommandSchema,QualityRelayReceiptSchema} from '@camery/ir/quality-relay';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {QualityLaunchApplication} from './quality-launch-application.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {decodeReadCursor,encodeReadCursor} from './projects/read-cursor.js';
import {QualityReviewTaskProofSchema} from '@camery/script/quality/node';
import {QualityReviewTaskCommandSchema,QualityReviewTaskReceiptSchema} from '@camery/ir/quality-relay';

interface Context {subject:unknown;projectId:string}
const hash=(value:unknown)=>projectCommandDigest(value,32768,'quality relay command digest');
export class QualityRelayApplication extends QualityLaunchApplication {
  async relayContext(input:Context&{command:unknown}){
    const context=this.context(input),query=captureProjectCommand(QualityRelayContextQuerySchema,input.command,'quality relay context',32768),options=this.configured(),key={...context.scope,runId:query.runId},progress=captureQualityProgress(key,await options.store.read(key,context.host));
    const reason=progress.run.authorId!==context.subject.userId?'not_author':!permissionsFor(context.subject,context.scope.tenantId,context.scope.projectId).includes('candidate:write')?'role_read_only':!options.store.readRelayOutbox||!options.store.readRelaySelected||!options.store.relaySelected?'writer_missing':!options.relayEnabled?'writes_disabled':'available';
    return QualityRelayContextSchema.parse({contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,runId:key.runId,runDigest:progress.run.digest,stateDigest:progress.state.digest,authorId:progress.run.authorId,taskId:qualityReviewTaskId(key),canRelay:reason==='available',canEnsureReviewTask:progress.run.authorId===context.subject.userId&&permissionsFor(context.subject,context.scope.tenantId,context.scope.projectId).includes('candidate:write')&&options.relayEnabled===true&&!!options.store.readRelayOutbox&&!!options.store.readReviewTask&&!!options.store.ensureReviewTask&&progress.state.projection.status==='reviewed_candidate',reason,readOnly:true,currentness:'not_checked'});
  }
  private async originalReviewTask(context:ReturnType<QualityRelayApplication['context']>,command:z.infer<typeof QualityReviewTaskCommandSchema>){
    const options=this.configured(),read=options.store.readReviewTask;if(!read)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality logical task reader unavailable');const key={...context.scope,runId:command.runId};
    const proof=captureProjectCommand(QualityReviewTaskProofSchema,await read.call(options.store,key,{expectedRunDigest:command.expectedRunDigest,expectedStateDigest:command.expectedStateDigest},context.host),'quality actual logical task proof',8192);
    if(proof.key.tenantId!==key.tenantId||proof.key.projectId!==key.projectId||proof.key.runId!==key.runId||proof.runDigest!==command.expectedRunDigest||proof.authorId!==context.subject.userId||proof.taskId!==qualityReviewTaskId(key))throw new ProjectApplicationError('CONFLICT','quality actual logical task binding');
    return QualityReviewTaskReceiptSchema.parse({contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,subjectId:context.subject.userId,runId:key.runId,runDigest:proof.runDigest,authorId:proof.authorId,taskId:proof.taskId,commandDigest:hash(command),sourceStatus:proof.sourceStatus,stateBinding:proof.stateBinding,taskContinuation:proof.taskContinuation,humanReview:proof.humanReview});
  }
  async reviewTaskRecord(input:Context&{command:unknown}){const context=this.context(input),command=captureProjectCommand(QualityReviewTaskCommandSchema,input.command,'quality logical task record query',32768);return this.originalReviewTask(context,command);}
  async ensureReviewTask(input:Context&{command:unknown}){
    const context=this.context(input,true),command=captureProjectCommand(QualityReviewTaskCommandSchema,input.command,'quality logical task write',32768),options=this.configured();
    try{return await this.originalReviewTask(context,command);}catch(error){if(!(error instanceof QualityError)||error.code!=='INCOMPLETE')throw error;}
    if(!options.relayEnabled||!options.store.ensureReviewTask)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality logical task creation disabled');
    await options.store.ensureReviewTask({...context.scope,runId:command.runId},{expectedRunDigest:command.expectedRunDigest,expectedStateDigest:command.expectedStateDigest},context.host);return this.originalReviewTask(context,command);
  }
  async outbox(input:Context&{command:unknown}){
    const context=this.context(input),query=captureProjectCommand(QualityRelayPageQuerySchema,input.command,'quality relay page query',32768),options=this.configured(),read=options.store.readRelayOutbox;if(!read)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality outbox reader unavailable');
    const key={...context.scope,runId:query.runId},binding={kind:'quality-relay-outbox',...key,runDigest:query.expectedRunDigest,pendingOnly:query.pendingOnly,userId:context.subject.userId,sessionId:context.subject.sessionId},after=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({afterId:IntakeIdSchema})).afterId:undefined;
    const page=captureProjectCommand(QualityRelayListSchema,await read.call(options.store,key,{expectedRunDigest:query.expectedRunDigest,pendingOnly:query.pendingOnly,...(after?{afterId:after}:{})},context.host),'quality actual outbox page',131072);
    if(page.key.tenantId!==key.tenantId||page.key.projectId!==key.projectId||page.key.runId!==key.runId||page.runDigest!==query.expectedRunDigest||page.taskId!==qualityReviewTaskId(key)||page.items.some((row,index)=>row.outboxId<=(index===0?after??'':page.items[index-1]!.outboxId)||query.pendingOnly&&row.delivery!=='pending')||page.nextAfterId!==null&&(page.items.length!==20||page.nextAfterId!==page.items.at(-1)!.outboxId))throw new ProjectApplicationError('STORAGE_FAILED','quality outbox response binding');
    return QualityRelayPageSchema.parse({contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,subjectId:context.subject.userId,runId:key.runId,runDigest:page.runDigest,authorId:page.authorId,taskId:page.taskId,pendingOnly:query.pendingOnly,items:page.items,nextCursor:page.nextAfterId?encodeReadCursor(binding,{afterId:page.nextAfterId}):null,readOnly:true});
  }
  private async originalRelay(context:ReturnType<QualityRelayApplication['context']>,command:z.infer<typeof QualityRelayCommandSchema>){
    const options=this.configured(),read=options.store.readRelaySelected;if(!read)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality shared proof reader unavailable');const key={...context.scope,runId:command.runId};
    const proof=captureProjectCommand(QualityRelayProofSchema,await read.call(options.store,key,{expectedRunDigest:command.expectedRunDigest,items:command.items},context.host),'quality selected shared proof',32768);
    if(proof.key.tenantId!==key.tenantId||proof.key.projectId!==key.projectId||proof.key.runId!==key.runId||proof.runDigest!==command.expectedRunDigest||proof.authorId!==context.subject.userId||proof.taskId!==qualityReviewTaskId(key)||proof.items.length!==command.items.length||proof.items.some((item,index)=>item.outboxId!==command.items[index]!.outboxId||item.outboxDigest!==command.items[index]!.outboxDigest||item.payloadDigest!==command.items[index]!.payloadDigest))throw new ProjectApplicationError('CONFLICT','quality original shared proof binding');
    return QualityRelayReceiptSchema.parse({contractVersion:1,tenantId:key.tenantId,projectKey:key.projectId,subjectId:context.subject.userId,runId:key.runId,runDigest:proof.runDigest,authorId:proof.authorId,taskId:proof.taskId,commandDigest:hash(command),items:proof.items,sourceStatus:proof.sourceStatus,deliveryTime:proof.deliveryTime,taskContinuation:proof.taskContinuation,humanReview:proof.humanReview});
  }
  async relayRecord(input:Context&{command:unknown}){const context=this.context(input),command=captureProjectCommand(QualityRelayCommandSchema,input.command,'quality original relay query',32768);return this.originalRelay(context,command);}
  async relay(input:Context&{command:unknown}){
    const context=this.context(input,true),command=captureProjectCommand(QualityRelayCommandSchema,input.command,'quality selected relay write',32768),options=this.configured();
    try{return await this.originalRelay(context,command);}catch(error){if(!(error instanceof QualityError)||error.code!=='INCOMPLETE')throw error;}
    if(!options.relayEnabled||!options.store.relaySelected)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','quality selected relay disabled');
    await options.store.relaySelected({...context.scope,runId:command.runId},{expectedRunDigest:command.expectedRunDigest,items:command.items},context.host);
    return this.originalRelay(context,command);
  }
}
