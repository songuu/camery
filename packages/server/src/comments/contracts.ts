import type {LineCommentAnchor,LineCommentAuthor,LineCommentReceipt,LineCommentThread,CreateLineComment,ReplyLineComment,ResolveLineComment} from '@camery/ir/line-comments';

/** Constructed by a trusted host after it resolves the current user and project. */
export interface LineCommentContext{tenantId:string;projectId:string;nativeProjectId:string;author:LineCommentAuthor}
export type LineCommentOperation={kind:'create';command:CreateLineComment}|{kind:'reply';command:ReplyLineComment}|{kind:'state';command:ResolveLineComment};
export interface LineCommentHeader{threadId:string;anchor:LineCommentAnchor;revision:number;status:'open'|'resolved';createdAt:string;updatedAt:string;commentCount:number;eventCount:number}
export interface LineCommentCursor{createdAt:string;threadId:string}
export interface LineCommentListQuery{lineId?:string;status?:'open'|'resolved';cursor?:LineCommentCursor;limit?:number}
export interface LineCommentPage{items:LineCommentHeader[];nextCursor:LineCommentCursor|null}
export interface LineCommentStore{
  apply(context:LineCommentContext,operation:LineCommentOperation,now:()=>string,anchor?:()=>Promise<LineCommentAnchor>):Promise<LineCommentReceipt>;
  read(context:LineCommentContext,threadId:string):Promise<LineCommentThread|null>;
  list(context:LineCommentContext,query:LineCommentListQuery):Promise<LineCommentPage>;
}
export class LineCommentError extends Error{
  override readonly name='LineCommentError';
  constructor(readonly code:'INVALID_INPUT'|'NOT_FOUND'|'SOURCE_CHANGED'|'THREAD_CONFLICT'|'THREAD_RESOLVED'|'IDEMPOTENCY_CONFLICT'|'INPUT_LIMIT'|'STORAGE_FAILED'|'UNAVAILABLE',readonly operation:string){super(`Line comments ${operation} failed (${code})`);}
}
