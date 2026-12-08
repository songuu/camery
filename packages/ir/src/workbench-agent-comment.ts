import {z} from 'zod';
import {LineCommentSchema} from './line-comments.js';
import {LineCommentThreadHeaderSchema} from './line-comments-http.js';

/** A caller-supplied creative context copy. It is never proof of comment membership, current native source, authority or a task grant. */
export const WorkbenchAgentCommentContextSchema=z.strictObject({kind:z.literal('line_comment_copy'),trust:z.literal('untrusted_context_copy'),thread:LineCommentThreadHeaderSchema,comment:LineCommentSchema});
export type WorkbenchAgentCommentContext=z.infer<typeof WorkbenchAgentCommentContextSchema>;
export function hasWorkbenchAgentMention(body:string){return /(?:^|[^A-Za-z0-9_@])@Agent(?![A-Za-z0-9_])/i.test(body);}
