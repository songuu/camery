import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {LineCommentAuthorSchema,CreateLineCommentSchema,ReplyLineCommentSchema,ResolveLineCommentSchema} from '@camery/ir/line-comments';
import type {LineCommentAuthor} from '@camery/ir/line-comments';
import type {ProjectApplicationOptions} from '../projects/options.js';
import type {LineCommentListQuery,LineCommentStore} from './contracts.js';
import {LineCommentError} from './contracts.js';
import {commentAt,commentCapture,commentSnapshot} from './data.js';
import {createLineCommentAnchor,projectLineCommentThread,projectLineCommentAnchor,readLineCommentSource,LineCommentSourceError} from './projection.js';
import {LineCommentSourceQuerySchema,LineCommentHistoryQuerySchema,LineCommentHistorySchema} from '@camery/ir/line-comments-http';

interface HostContext{projectId:string;author:LineCommentAuthor}
export interface LineCommentsApplicationOptions{tenantId:string;identities:Pick<ProjectApplicationOptions['identities'],'resolveProject'>;reads:ProjectApplicationOptions['reads'];store:LineCommentStore;now?:()=>string}
const HostSchema=z.strictObject({projectId:IntakeIdSchema,author:LineCommentAuthorSchema});
/** Trusted internal application only. Transports must resolve and authorize the host context before calling. */
export class LineCommentsApplication{
  constructor(private readonly options:LineCommentsApplicationOptions){}
  private async context(input:HostContext){
    const captured=commentCapture(HostSchema,input),tenantId=commentCapture(IntakeIdSchema,this.options.tenantId),binding=await this.options.identities.resolveProject({tenantId,projectId:captured.projectId});
    if(binding.tenantId!==tenantId||binding.projectId!==captured.projectId)throw new LineCommentError('STORAGE_FAILED','project binding');
    return {tenantId,projectId:captured.projectId,nativeProjectId:binding.versionKey.projectId,author:captured.author,target:binding.versionKey};
  }
  private async head(context:Awaited<ReturnType<LineCommentsApplication['context']>>){
    const stored=await this.options.reads.head(context.target);if(!stored)throw new LineCommentError('NOT_FOUND','native project');if(stored.head.project.id!==context.nativeProjectId)throw new LineCommentError('STORAGE_FAILED','native project binding');return stored;
  }
  private scope(context:Awaited<ReturnType<LineCommentsApplication['context']>>){return {tenantId:context.tenantId,projectId:context.projectId,nativeProjectId:context.nativeProjectId,author:context.author};}
  async source(input:HostContext,query:unknown){
    const captured=commentCapture(LineCommentSourceQuerySchema,query),context=await this.context(input),stored=await this.head(context);
    try{return {contractVersion:1 as const,projectKey:context.projectId,...readLineCommentSource(stored.head,stored.writeVersion,captured),sourceStatus:'native_at_read' as const,readOnly:true as const};}
    catch(error){if(error instanceof LineCommentSourceError)throw new LineCommentError(error.code,error.operation);throw error;}
  }
  async historicalSource(input:HostContext,query:unknown){
    const captured=commentCapture(LineCommentHistoryQuerySchema,query),context=await this.context(input),thread=await this.options.store.read(this.scope(context),captured.threadId);
    if(!thread)throw new LineCommentError('NOT_FOUND','historical source thread');
    if(thread.threadId!==captured.threadId)throw new LineCommentError('STORAGE_FAILED','historical source thread identity');
    if(thread.revision!==captured.expectedThreadRevision)throw new LineCommentError('THREAD_CONFLICT','historical source thread revision');
    const anchor=thread.anchor,current=await this.head(context);
    if(anchor.projectId!==context.nativeProjectId||current.head.revision.number!==captured.expectedSnapshotRevision||current.writeVersion!==captured.expectedWriteVersion)throw new LineCommentError('SOURCE_CHANGED','historical source read baseline');
    const history=await this.options.reads.history({target:context.target,collection:'lines',objectId:anchor.lineId,expectedRevision:captured.expectedSnapshotRevision,...(anchor.lineVersion<Number.MAX_SAFE_INTEGER?{beforeVersion:anchor.lineVersion+1}:{}),limit:1});
    if(!history||history.snapshotRevision!==captured.expectedSnapshotRevision||history.writeVersion!==captured.expectedWriteVersion)throw new LineCommentError('SOURCE_CHANGED','historical source window');
    if(history.items.length>1)throw new LineCommentError('STORAGE_FAILED','historical source row count');
    const row=history.items[0];if(!row||row.version!==anchor.lineVersion||row.value===null)throw new LineCommentError('NOT_FOUND','historical line version');
    // Line history confirms the original text and direct IDs, not every ancestor's historical contents.
    const result=LineCommentHistorySchema.safeParse(commentSnapshot({contractVersion:1,projectKey:context.projectId,threadId:thread.threadId,threadRevision:thread.revision,anchor,projectId:context.nativeProjectId,snapshotRevision:history.snapshotRevision,writeVersion:history.writeVersion,recordedSnapshotRevision:row.snapshot_revision,changeId:row.change_set_id,line:row.value,sourceStatus:'historical_line_at_read',ancestryProof:'not_loaded',readOnly:true},983040));
    if(!result.success)throw new LineCommentError('STORAGE_FAILED','historical source binding');return result.data;
  }
  async create(input:HostContext,command:unknown){
    const captured=commentCapture(CreateLineCommentSchema,command),context=await this.context(input),scope=this.scope(context);
    return this.options.store.apply(scope,{kind:'create',command:captured},()=>commentAt(this.options.now?.()??new Date().toISOString()),async()=>{
      const stored=await this.head(context);try{return createLineCommentAnchor(stored.head,stored.writeVersion,captured);}catch(error){if(error instanceof LineCommentSourceError)throw new LineCommentError(error.code,error.operation);throw error;}
    });
  }
  async reply(input:HostContext,command:unknown){const captured=commentCapture(ReplyLineCommentSchema,command),context=await this.context(input);return this.options.store.apply(this.scope(context),{kind:'reply',command:captured},()=>commentAt(this.options.now?.()??new Date().toISOString()));}
  async setStatus(input:HostContext,command:unknown){const captured=commentCapture(ResolveLineCommentSchema,command),context=await this.context(input);return this.options.store.apply(this.scope(context),{kind:'state',command:captured},()=>commentAt(this.options.now?.()??new Date().toISOString()));}
  async read(input:HostContext,threadId:string){
    const id=commentCapture(IntakeIdSchema,threadId),context=await this.context(input),thread=await this.options.store.read(this.scope(context),id);if(!thread)throw new LineCommentError('NOT_FOUND','thread');const current=await this.head(context);
    try{return projectLineCommentThread(thread,current.head,current.writeVersion);}catch(error){if(error instanceof LineCommentSourceError)throw new LineCommentError(error.code,error.operation);throw error;}
  }
  async list(input:HostContext,query:LineCommentListQuery){const captured=commentSnapshot(query,8192),context=await this.context(input);return this.options.store.list(this.scope(context),captured);}
  async listCurrent(input:HostContext,query:LineCommentListQuery){
    const captured=commentSnapshot(query,8192),context=await this.context(input),page=await this.options.store.list(this.scope(context),captured),current=await this.head(context);
    try{return {...page,items:page.items.map(header=>({...header,...projectLineCommentAnchor(header.anchor,current.head,current.writeVersion)}))};}
    catch(error){if(error instanceof LineCommentSourceError)throw new LineCommentError(error.code,error.operation);throw error;}
  }
}
