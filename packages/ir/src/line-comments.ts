import {z} from 'zod';
import {DialogueLine,StableId} from './schema';
import {IntakeIdSchema} from './trend-intake.js';

const stable=StableId.refine(value=>value.length===26);
const integer=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),positive=integer.min(1);
const text=(max:number)=>z.string().min(1).max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const required=(max:number)=>text(max).refine(value=>value.trim().length>0);
const at=z.iso.datetime({precision:3}).refine(value=>{const date=new Date(value);return Number.isFinite(date.getTime())&&date.toISOString()===value;});
const selection={start:integer,end:positive,quote:text(2000)};
const exactSelection=(value:{start:number;end:number;quote:string})=>value.start<value.end&&value.quote.length===value.end-value.start;

/** Immutable UTF-16 half-open range in one exact native DialogueLine version. */
export const LineCommentAnchorSchema=z.strictObject({
  projectId:stable,packageId:stable,snapshotRevision:positive,writeVersion:positive,
  lineId:stable,lineVersion:positive,beatId:stable,sceneId:stable,episodeId:stable,speakerId:stable,
  kind:DialogueLine.shape.kind,...selection,
}).refine(exactSelection,{message:'Quote length must equal the nonempty UTF-16 selection'});
export type LineCommentAnchor=z.infer<typeof LineCommentAnchorSchema>;

export const LineCommentAuthorSchema=z.strictObject({userId:IntakeIdSchema,label:required(120)});
export type LineCommentAuthor=z.infer<typeof LineCommentAuthorSchema>;
export const LineCommentSchema=z.strictObject({commentId:IntakeIdSchema,author:LineCommentAuthorSchema,body:required(4000),createdAt:at});
export type LineComment=z.infer<typeof LineCommentSchema>;
export const LineCommentEventSchema=z.strictObject({operationId:IntakeIdSchema,author:LineCommentAuthorSchema,kind:z.enum(['resolve','reopen']),reason:required(500),at});
export type LineCommentEvent=z.infer<typeof LineCommentEventSchema>;

export const LineCommentThreadSchema=z.strictObject({
  contractVersion:z.literal(1),threadId:IntakeIdSchema,anchor:LineCommentAnchorSchema,createdAt:at,revision:positive,
  status:z.enum(['open','resolved']),comments:z.array(LineCommentSchema).min(1).max(500),events:z.array(LineCommentEventSchema).max(500),
}).superRefine((thread,context)=>{
  if(thread.revision!==thread.comments.length+thread.events.length)context.addIssue({code:'custom',path:['revision'],message:'Every appended comment or status event advances the thread revision once'});
  if(thread.createdAt!==thread.comments[0]?.createdAt)context.addIssue({code:'custom',path:['createdAt'],message:'Thread creation time must match its first comment'});
  if(new Set(thread.comments.map(comment=>comment.commentId)).size!==thread.comments.length)context.addIssue({code:'custom',path:['comments'],message:'Comment IDs must be unique within a thread'});
  if(new Set(thread.events.map(event=>event.operationId)).size!==thread.events.length)context.addIssue({code:'custom',path:['events'],message:'Status operation IDs must be unique within a thread'});
  let status:'open'|'resolved'='open';
  for(const event of thread.events){
    if((event.kind==='resolve'&&status==='resolved')||(event.kind==='reopen'&&status==='open'))context.addIssue({code:'custom',path:['events'],message:'Status events must describe actual state transitions'});
    status=event.kind==='resolve'?'resolved':'open';
  }
  if(thread.status!==status)context.addIssue({code:'custom',path:['status'],message:'Thread status must match its latest status event'});
});
export type LineCommentThread=z.infer<typeof LineCommentThreadSchema>;

export const CreateLineCommentSchema=z.strictObject({
  operationId:IntakeIdSchema,threadId:IntakeIdSchema,expectedSnapshotRevision:positive,expectedWriteVersion:positive,
  lineId:stable,lineVersion:positive,...selection,body:required(4000),
}).refine(exactSelection,{message:'Quote length must equal the nonempty UTF-16 selection'});
export type CreateLineComment=z.infer<typeof CreateLineCommentSchema>;
export const ReplyLineCommentSchema=z.strictObject({operationId:IntakeIdSchema,threadId:IntakeIdSchema,expectedThreadRevision:positive,body:required(4000)});
export type ReplyLineComment=z.infer<typeof ReplyLineCommentSchema>;
export const ResolveLineCommentSchema=z.strictObject({operationId:IntakeIdSchema,threadId:IntakeIdSchema,expectedThreadRevision:positive,status:z.enum(['open','resolved']),reason:required(500)});
export type ResolveLineComment=z.infer<typeof ResolveLineCommentSchema>;
export const LineCommentReceiptSchema=z.strictObject({
  contractVersion:z.literal(1),operationId:IntakeIdSchema,threadId:IntakeIdSchema,threadRevision:positive,
  kind:z.enum(['create','reply','resolve','reopen']),commentId:IntakeIdSchema.nullable(),at,replayed:z.boolean(),
}).refine(receipt=>(receipt.kind==='create'||receipt.kind==='reply')?receipt.commentId!==null:receipt.commentId===null,{message:'Comment operations require a comment ID; status operations do not create a comment'});
export type LineCommentReceipt=z.infer<typeof LineCommentReceiptSchema>;
