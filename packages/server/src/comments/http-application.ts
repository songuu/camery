import {authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {LineCommentThreadListQuerySchema,LineCommentMessagesQuerySchema} from '@camery/ir/line-comments-http';
import {LineCommentsApplication,type LineCommentsApplicationOptions} from './application.js';
import {LineCommentError} from './contracts.js';
import {commentCapture} from './data.js';
import {encodeReadCursor,decodeReadCursor} from '../projects/read-cursor.js';

export interface LineCommentsHttpOptions extends LineCommentsApplicationOptions{writesEnabled:boolean}
interface Context{subject:unknown;projectId:string}
const position=z.strictObject({offset:z.number().int().min(0).max(500)});
const listPosition=z.strictObject({createdAt:z.iso.datetime({precision:3}),threadId:IntakeIdSchema});

/** Optional transport over the existing comment transaction; author identity always comes from the host session. */
export class LineCommentsHttpApplication{
  private readonly core:LineCommentsApplication|null;
  constructor(private readonly tenantId:string,private readonly options?:LineCommentsHttpOptions){
    if(options&&options.tenantId!==tenantId)throw new Error('Line comments tenant mismatch');
    this.core=options?new LineCommentsApplication(options):null;
  }
  private context(input:Context,write=false){
    const subject=parseIdentity(input.subject),projectId=commentCapture(IntakeIdSchema,input.projectId);
    authorize(subject,this.tenantId,projectId,write?'candidate:write':'project:read');
    if(write&&(!this.core||!this.options?.writesEnabled))throw new LineCommentError('UNAVAILABLE','comment writes');
    return {subject,projectId,author:{userId:subject.userId,label:subject.userId.slice(0,120)}};
  }
  private app(){if(!this.core)throw new LineCommentError('UNAVAILABLE','comments runtime');return this.core;}
  private host(context:ReturnType<LineCommentsHttpApplication['context']>){return {projectId:context.projectId,author:context.author};}
  private binding(context:ReturnType<LineCommentsHttpApplication['context']>){return {tenantId:this.tenantId,projectId:context.projectId,userId:context.subject.userId,sessionId:context.subject.sessionId};}
  capabilities(input:Context){
    const context=this.context(input),enabled=!!this.core,canWrite=enabled&&!!this.options?.writesEnabled&&permissionsFor(context.subject,this.tenantId,context.projectId).includes('candidate:write');
    return {contractVersion:1 as const,projectKey:context.projectId,enabled,canWrite,reason:!enabled?'not_configured' as const:!this.options?.writesEnabled?'writes_disabled' as const:!canWrite?'role_read_only' as const:null};
  }
  async threads(input:Context&{query:unknown}){
    const context=this.context(input),query=commentCapture(LineCommentThreadListQuerySchema,input.query),binding={kind:'line-comment-threads',...this.binding(context),lineId:query.lineId??null,status:query.status??null};
    const cursor=query.cursor?decodeReadCursor(binding,query.cursor,listPosition):undefined;
    const page=await this.app().listCurrent(this.host(context),{...(query.lineId?{lineId:query.lineId}:{}),...(query.status?{status:query.status}:{}),...(query.limit?{limit:query.limit}:{}),...(cursor?{cursor}:{})});
    return {contractVersion:1 as const,projectKey:context.projectId,items:page.items,nextCursor:page.nextCursor?encodeReadCursor(binding,page.nextCursor):null};
  }
  source(input:Context&{query:unknown}){const context=this.context(input);return this.app().source(this.host(context),input.query);}
  historicalSource(input:Context&{query:unknown}){const context=this.context(input);return this.app().historicalSource(this.host(context),input.query);}
  async thread(input:Context&{threadId:string}){
    const context=this.context(input),{thread,...source}=await this.app().read(this.host(context),input.threadId);
    return {contractVersion:1 as const,projectKey:context.projectId,thread:{threadId:thread.threadId,anchor:thread.anchor,revision:thread.revision,status:thread.status,createdAt:thread.createdAt,updatedAt:null,commentCount:thread.comments.length,eventCount:thread.events.length,...source}};
  }
  async messages(input:Context&{threadId:string;query:unknown}){
    const context=this.context(input),query=commentCapture(LineCommentMessagesQuerySchema,input.query),{thread}=await this.app().read(this.host(context),input.threadId);
    if(thread.revision!==query.expectedThreadRevision)throw new LineCommentError('THREAD_CONFLICT','thread page revision');
    const binding={kind:'line-comment-messages',...this.binding(context),threadId:thread.threadId,revision:thread.revision,section:query.section};
    const start=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0,total=query.section==='comments'?thread.comments.length:thread.events.length;
    if(start>total)throw new LineCommentError('INVALID_INPUT','thread page cursor');
    const rows=query.section==='comments'?thread.comments:thread.events;
    let end=start,bytes=0;
    // JSON escaping can be larger than UTF-16 text; carry only complete rows to the next page.
    while(end<total&&end-start<(query.limit??20)){
      const next=Buffer.byteLength(JSON.stringify(rows[end]),'utf8')+1;
      if(bytes+next>786432)break;
      bytes+=next;end++;
    }
    if(end===start&&start<total)throw new LineCommentError('STORAGE_FAILED','thread row response budget');
    return {contractVersion:1 as const,projectKey:context.projectId,threadId:thread.threadId,threadRevision:thread.revision,section:query.section,total,
      comments:query.section==='comments'?thread.comments.slice(start,end):[],events:query.section==='events'?thread.events.slice(start,end):[],
      nextCursor:end<total?encodeReadCursor(binding,{offset:end}):null};
  }
  create(input:Context&{command:unknown}){const context=this.context(input,true);return this.app().create(this.host(context),input.command);}
  reply(input:Context&{command:unknown}){const context=this.context(input,true);return this.app().reply(this.host(context),input.command);}
  setStatus(input:Context&{command:unknown}){const context=this.context(input,true);return this.app().setStatus(this.host(context),input.command);}
}
