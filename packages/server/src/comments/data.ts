import {createHash} from 'node:crypto';
import {z} from 'zod';
import {StableId} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {LineCommentAuthorSchema,CreateLineCommentSchema,ReplyLineCommentSchema,ResolveLineCommentSchema} from '@camery/ir/line-comments';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import type {LineCommentContext,LineCommentOperation} from './contracts.js';
import {LineCommentError} from './contracts.js';

export const CommentContextSchema=z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,nativeProjectId:StableId,author:LineCommentAuthorSchema});
const OperationSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('create'),command:CreateLineCommentSchema}),z.strictObject({kind:z.literal('reply'),command:ReplyLineCommentSchema}),z.strictObject({kind:z.literal('state'),command:ResolveLineCommentSchema}),
]);
export function commentSnapshot<T>(input:T,bytes=16_777_216):T{try{return snapshotJson(input,bytes,4096);}catch(error){throw new LineCommentError(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT','data boundary');}}
export function commentCapture<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{const parsed=schema.safeParse(commentSnapshot(input,65536));if(!parsed.success)throw new LineCommentError('INVALID_INPUT','command');return parsed.data;}
export function commentContext(input:LineCommentContext):LineCommentContext{return commentCapture(CommentContextSchema,input);}
export function commentOperation(input:LineCommentOperation):LineCommentOperation{return commentCapture(OperationSchema,input);}
export function commentHash(input:unknown):string{
  const value=commentSnapshot(input),serialized=JSON.stringify(value,(_key:string,entry:unknown)=>entry!==null&&typeof entry==='object'&&!Array.isArray(entry)?Object.fromEntries(Object.entries(entry).sort(([a],[b])=>a<b?-1:a>b?1:0)):entry);
  return createHash('sha256').update(serialized).digest('hex');
}
export function commentAt(input:string):string{const parsed=z.iso.datetime({precision:3}).safeParse(input);if(!parsed.success||!Number.isFinite(Date.parse(input)))throw new LineCommentError('STORAGE_FAILED','host clock');return input;}
