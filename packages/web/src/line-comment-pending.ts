import type {CreateLineComment,ReplyLineComment,ResolveLineComment} from '@camery/ir/line-comments';

export type LineCommentPendingEntry={kind:'create';command:CreateLineComment}|{kind:'reply';command:ReplyLineComment}|{kind:'status';command:ResolveLineComment};

/** Explicit file export only. No credential, automatic download or browser persistence. */
export function exportLineCommentPending(projectId:string,entry:LineCommentPendingEntry){
  const url=URL.createObjectURL(new Blob([JSON.stringify({schema:'camery.line-comment-pending/local-v1',projectId,...entry},null,2)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`line-comment-pending-${entry.command.operationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
