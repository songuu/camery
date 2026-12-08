import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {LineCommentThreadSchema,type LineComment,type LineCommentEvent} from '@camery/ir/line-comments';
import {LineCommentThreadHeaderSchema} from '@camery/ir/line-comments-http';
import {ApiError,type ApiClient} from './api.js';

export type LineCommentExportHeader=z.infer<typeof LineCommentThreadHeaderSchema>;
export interface LineCommentExportScope{tenantId:string;projectKey:string;subjectId:string}
const Scope=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
const MAX_BYTES=8_388_608;
const RecordSchema=z.strictObject({
  schema:z.literal('camery.line-comment-record/v1'),scope:Scope,header:LineCommentThreadHeaderSchema,
  comments:LineCommentThreadSchema.shape.comments,events:LineCommentThreadSchema.shape.events,
  boundary:z.strictObject({coverage:z.literal('complete_fixed_thread_revision'),authority:z.literal('discussion_copy_only'),historicalLine:z.literal('not_included'),currentLine:z.literal('not_included'),pendingCommands:z.literal('not_included'),nativeApproval:z.literal('not_loaded')}),
});
export type LineCommentExportRecord=z.infer<typeof RecordSchema>;

function capture(input:unknown):LineCommentExportRecord{
  const parsed=RecordSchema.safeParse(snapshotJson(input,MAX_BYTES));if(!parsed.success)throw new ApiError('BAD_RESPONSE');
  const value=parsed.data,{header,comments,events}=value;
  const thread=LineCommentThreadSchema.safeParse({contractVersion:1,threadId:header.threadId,anchor:header.anchor,createdAt:header.createdAt,revision:header.revision,status:header.status,comments,events});
  if(!thread.success||comments.length!==header.commentCount||events.length!==header.eventCount)throw new ApiError('BAD_RESPONSE');
  return value;
}

/** Read both original sections at one revision; never merge a changed thread into the partial copy. */
export async function readLineCommentExport(client:ApiClient,scope:LineCommentExportScope,input:LineCommentExportHeader,signal:AbortSignal,current:()=>boolean,onProgress:(comments:number,events:number)=>void):Promise<LineCommentExportRecord|null>{
  const owner=Scope.parse(snapshotJson(scope,4096)),header=LineCommentThreadHeaderSchema.parse(snapshotJson(input,32768));
  const comments:LineComment[]=[],events:LineCommentEvent[]=[];
  for(const section of ['comments','events'] as const){
    const total=section==='comments'?header.commentCount:header.eventCount,seenCursors=new Set<string>();
    let cursor:string|undefined;
    for(;;){
      if(signal.aborted||!current())return null;
      const page=await client.lineCommentMessages(owner.projectKey,header.threadId,{section,expectedThreadRevision:header.revision,limit:50,...(cursor===undefined?{}:{cursor})},signal);
      if(signal.aborted||!current())return null;
      if(page.projectKey!==owner.projectKey||page.threadId!==header.threadId||page.threadRevision!==header.revision||page.section!==section||page.total!==total)throw new ApiError('BAD_RESPONSE');
      if(section==='comments')comments.push(...page.comments);else events.push(...page.events);
      const count=section==='comments'?comments.length:events.length;
      if(count>total||page.nextCursor!==null&&(count===total||(section==='comments'?page.comments:page.events).length===0))throw new ApiError('BAD_RESPONSE');
      onProgress(comments.length,events.length);
      if(page.nextCursor===null){if(count!==total)throw new ApiError('BAD_RESPONSE');break;}
      if(seenCursors.has(page.nextCursor))throw new ApiError('BAD_RESPONSE');
      seenCursors.add(page.nextCursor);cursor=page.nextCursor;
    }
  }
  if(signal.aborted||!current())return null;
  return capture({schema:'camery.line-comment-record/v1',scope:owner,header,comments,events,boundary:{coverage:'complete_fixed_thread_revision',authority:'discussion_copy_only',historicalLine:'not_included',currentLine:'not_included',pendingCommands:'not_included',nativeApproval:'not_loaded'}});
}

export function lineCommentRecordBlob(input:LineCommentExportRecord,format:'json'|'text'):Blob{
  const value=capture(input),{header}=value,exact=JSON.stringify(value,null,2);
  const text=format==='json'?exact+'\n':[
    'CAMERY / 完整台词讨论副本',`业务项目：${value.scope.projectKey}`,`原讨论：${header.threadId} / 修订 ${header.revision}`,`讨论状态：${header.status==='open'?'进行中':'已解决'}`,
    `原生台词：${header.anchor.lineId} / v${header.anchor.lineVersion}`,`原 UTF-16 范围：[${header.anchor.start}, ${header.anchor.end})`,`原引用：\n${header.anchor.quote}`,
    `原来源观察：${header.sourceState} / 台词版本 ${header.currentLineVersion??'已删除'}`,`原读取窗口：${header.currentSnapshotRevision} / ${header.currentWriteVersion}`,
    '这是原讨论修订的完整副本；两类记录分别沿原顺序，不按时间戳猜合并顺序。历史全文、当前台词、待确认命令和原生审批证明未包含。','',
    `评论全文 / 共 ${value.comments.length} 条`,...value.comments.flatMap((comment,index)=>[`${index+1}. ${comment.author.label} / ${comment.author.userId}`,`${comment.createdAt} / ${comment.commentId}`,comment.body,'']),
    `状态事件与理由 / 共 ${value.events.length} 条`,...value.events.flatMap((event,index)=>[`${index+1}. ${event.kind==='resolve'?'解决讨论':'重新打开'} / ${event.author.label} / ${event.author.userId}`,`${event.at} / ${event.operationId}`,event.reason,'']),
    '精确记录 JSON（含完整锚、身份、原字符串与边界）',exact,'',
  ].join('\n');
  const file=new Blob([format==='text'?'\uFEFF':'',text],{type:format==='json'?'application/json;charset=utf-8':'text/plain;charset=utf-8'});
  if(file.size>MAX_BYTES)throw new ApiError('INPUT_LIMIT');return file;
}

export function downloadLineCommentRecord(record:LineCommentExportRecord,format:'json'|'text'):void{
  const url=URL.createObjectURL(lineCommentRecordBlob(record,format));
  try{const link=document.createElement('a');link.href=url;link.download=`line-discussion-${record.header.threadId}-r${record.header.revision}.${format==='json'?'json':'txt'}`;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
