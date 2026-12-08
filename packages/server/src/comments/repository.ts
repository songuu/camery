import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {StableId} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {LineCommentAnchorSchema,LineCommentReceiptSchema,LineCommentThreadSchema} from '@camery/ir/line-comments';
import type {LineCommentAnchor,LineCommentReceipt,LineCommentThread} from '@camery/ir/line-comments';
import {LineCommentError} from './contracts.js';
import type {LineCommentContext,LineCommentOperation,LineCommentListQuery,LineCommentPage,LineCommentStore} from './contracts.js';
import {commentAt,commentCapture,commentContext,commentHash,commentOperation,commentSnapshot} from './data.js';
import {commentTransaction} from './transaction.js';

const ListSchema=z.strictObject({lineId:StableId.optional(),status:z.enum(['open','resolved']).optional(),limit:z.number().int().min(1).max(50).default(20),cursor:z.strictObject({createdAt:z.iso.datetime({precision:3}),threadId:IntakeIdSchema}).optional()});
const utc=(column:string)=>`pg_catalog.to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
type ThreadRow={native_project_id:string;thread_id:string;line_id:string;line_version:string;revision:string;status:string;record:unknown;record_digest:string};
const identity=(context:LineCommentContext)=>({tenantId:context.tenantId,projectId:context.projectId,nativeProjectId:context.nativeProjectId});
function threadRecord(row:ThreadRow,context:LineCommentContext):LineCommentThread{
  const parsed=LineCommentThreadSchema.safeParse(commentSnapshot(row.record));
  if(!parsed.success||row.native_project_id!==context.nativeProjectId||parsed.data.anchor.projectId!==context.nativeProjectId||parsed.data.threadId!==row.thread_id||parsed.data.anchor.lineId!==row.line_id||parsed.data.anchor.lineVersion!==Number(row.line_version)||parsed.data.revision!==Number(row.revision)||parsed.data.status!==row.status||commentHash(parsed.data)!==row.record_digest)throw new LineCommentError('STORAGE_FAILED','stored thread binding');
  return parsed.data;
}
async function findThread(client:PoolClient,context:LineCommentContext,threadId:string):Promise<LineCommentThread|null>{
  const rows=await client.query<ThreadRow>('SELECT native_project_id,thread_id,line_id,line_version::text,revision::text,status,record,record_digest FROM camery_comments.line_threads WHERE tenant_id=$1 AND project_id=$2 AND thread_id=$3',[context.tenantId,context.projectId,threadId]);
  return rows.rows[0]?threadRecord(rows.rows[0],context):null;
}
function storedReceipt(value:unknown):LineCommentReceipt{const parsed=LineCommentReceiptSchema.safeParse(commentSnapshot(value));if(!parsed.success||parsed.data.replayed)throw new LineCommentError('STORAGE_FAILED','stored operation receipt');return parsed.data;}

/** Comments never edit native content. The mutable thread projection is backed by immutable operation/receipt rows. */
export class PostgresLineCommentStore implements LineCommentStore{
  constructor(private readonly pool:Pool){}
  async apply(suppliedContext:LineCommentContext,input:LineCommentOperation,now:()=>string,loadAnchor?:()=>Promise<LineCommentAnchor>):Promise<LineCommentReceipt>{
    const context=commentContext(suppliedContext),operation=commentOperation(input),command=operation.command,scope=identity(context),requestDigest=commentHash({scope,actorId:context.author.userId,operation});
    return commentTransaction(this.pool,'append line comment',false,`camery-line-comments:${commentHash([context.tenantId,context.projectId])}`,async client=>{
      const prior=await client.query<{actor_id:string;request_digest:string;operation:unknown;receipt:unknown;receipt_digest:string;thread_id:string}>('SELECT actor_id,request_digest,operation,receipt,receipt_digest,thread_id FROM camery_comments.line_operations WHERE tenant_id=$1 AND project_id=$2 AND operation_id=$3',[context.tenantId,context.projectId,command.operationId]);
      if(prior.rows[0]){
        const row=prior.rows[0];if(row.actor_id!==context.author.userId||row.request_digest!==requestDigest)throw new LineCommentError('IDEMPOTENCY_CONFLICT','operation identity');
        const original=commentOperation(row.operation as LineCommentOperation),receipt=storedReceipt(row.receipt);
        if(commentHash({scope,actorId:row.actor_id,operation:original})!==row.request_digest||commentHash(receipt)!==row.receipt_digest||receipt.operationId!==command.operationId||receipt.threadId!==command.threadId||row.thread_id!==command.threadId)throw new LineCommentError('STORAGE_FAILED','operation receipt binding');
        return {...receipt,replayed:true};
      }
      const existing=await findThread(client,context,command.threadId),at=commentAt(now()),commentId=`comment_${commentHash({scope,operationId:command.operationId})}`;
      let next:LineCommentThread,kind:LineCommentReceipt['kind'],createdCommentId:string|null;
      if(operation.kind==='create'){
        if(existing)throw new LineCommentError('THREAD_CONFLICT','thread already exists');
        if(!loadAnchor)throw new LineCommentError('STORAGE_FAILED','source reader required');
        const parsed=LineCommentAnchorSchema.safeParse(commentSnapshot(await loadAnchor(),65536));
        if(!parsed.success)throw new LineCommentError('STORAGE_FAILED','source anchor');const anchor=parsed.data,create=operation.command;
        if(anchor.projectId!==context.nativeProjectId||anchor.lineId!==create.lineId||anchor.lineVersion!==create.lineVersion||anchor.snapshotRevision!==create.expectedSnapshotRevision||anchor.writeVersion!==create.expectedWriteVersion||anchor.start!==create.start||anchor.end!==create.end||anchor.quote!==create.quote)throw new LineCommentError('STORAGE_FAILED','source anchor binding');
        next={contractVersion:1,threadId:command.threadId,anchor,createdAt:at,revision:1,status:'open',comments:[{commentId,author:context.author,body:create.body,createdAt:at}],events:[]};kind='create';createdCommentId=commentId;
      }else{
        if(!existing)throw new LineCommentError('NOT_FOUND','comment thread');
        if(existing.revision!==operation.command.expectedThreadRevision)throw new LineCommentError('THREAD_CONFLICT','thread revision');
        next={...existing,revision:existing.revision+1};
        if(operation.kind==='reply'){
          if(existing.status==='resolved')throw new LineCommentError('THREAD_RESOLVED','reply requires reopening');
          if(existing.comments.length>=500)throw new LineCommentError('INPUT_LIMIT','thread comment count');
          next.comments=[...existing.comments,{commentId,author:context.author,body:operation.command.body,createdAt:at}];kind='reply';createdCommentId=commentId;
        }else{
          if(existing.status===operation.command.status)throw new LineCommentError('THREAD_CONFLICT','status already applied');
          if(existing.events.length>=500)throw new LineCommentError('INPUT_LIMIT','thread status count');
          kind=operation.command.status==='resolved'?'resolve':'reopen';createdCommentId=null;next.status=operation.command.status;
          next.events=[...existing.events,{operationId:command.operationId,author:context.author,kind,reason:operation.command.reason,at}];
        }
      }
      const checked=LineCommentThreadSchema.safeParse(next);if(!checked.success)throw new LineCommentError('STORAGE_FAILED','thread projection');next=checked.data;
      const receipt=LineCommentReceiptSchema.parse({contractVersion:1,operationId:command.operationId,threadId:command.threadId,threadRevision:next.revision,kind,commentId:createdCommentId,at,replayed:false});
      if(!existing){await client.query('INSERT INTO camery_comments.line_threads(tenant_id,project_id,native_project_id,thread_id,line_id,line_version,revision,status,created_at,updated_at,record,record_digest) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamptz,$9::timestamptz,$10::jsonb,$11)',[context.tenantId,context.projectId,context.nativeProjectId,next.threadId,next.anchor.lineId,next.anchor.lineVersion,next.revision,next.status,at,JSON.stringify(next),commentHash(next)]);}
      else{const updated=await client.query('UPDATE camery_comments.line_threads SET revision=$4,status=$5,updated_at=$6::timestamptz,record=$7::jsonb,record_digest=$8 WHERE tenant_id=$1 AND project_id=$2 AND thread_id=$3 AND revision=$9 RETURNING thread_id',[context.tenantId,context.projectId,next.threadId,next.revision,next.status,at,JSON.stringify(next),commentHash(next),existing.revision]);if(updated.rows.length!==1)throw new LineCommentError('THREAD_CONFLICT','thread update');}
      await client.query('INSERT INTO camery_comments.line_operations(tenant_id,project_id,operation_id,thread_id,actor_id,request_digest,operation,receipt,receipt_digest,created_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10::timestamptz)',[context.tenantId,context.projectId,command.operationId,command.threadId,context.author.userId,requestDigest,JSON.stringify(operation),JSON.stringify(receipt),commentHash(receipt),at]);
      return receipt;
    });
  }
  async read(suppliedContext:LineCommentContext,id:string):Promise<LineCommentThread|null>{
    const context=commentContext(suppliedContext),threadId=commentCapture(IntakeIdSchema,id);
    return commentTransaction(this.pool,'read comment thread',true,null,client=>findThread(client,context,threadId));
  }
  async list(suppliedContext:LineCommentContext,input:LineCommentListQuery):Promise<LineCommentPage>{
    const context=commentContext(suppliedContext),query=commentCapture(ListSchema,input);
    return commentTransaction(this.pool,'list line comments',true,null,async client=>{
      const values:unknown[]=[context.tenantId,context.projectId,context.nativeProjectId,query.limit+1],where:string[]=[];
      if(query.lineId){values.push(query.lineId);where.push(`line_id=$${values.length}`);}if(query.status){values.push(query.status);where.push(`status=$${values.length}`);}
      if(query.cursor){values.push(query.cursor.createdAt,query.cursor.threadId);where.push(`(created_at,thread_id)<($${values.length-1}::timestamptz,$${values.length})`);}
      const rows=await client.query<{thread_id:string;anchor:unknown;revision:string;status:'open'|'resolved';created_at:string;updated_at:string;comment_count:number;event_count:number}>(`SELECT thread_id,record->'anchor' AS anchor,revision::text,status,${utc('created_at')} AS created_at,${utc('updated_at')} AS updated_at,pg_catalog.jsonb_array_length(record->'comments') AS comment_count,pg_catalog.jsonb_array_length(record->'events') AS event_count FROM camery_comments.line_threads WHERE tenant_id=$1 AND project_id=$2 AND native_project_id=$3${where.length?' AND '+where.join(' AND '):''} ORDER BY created_at DESC,thread_id DESC LIMIT $4`,values);
      const items=rows.rows.slice(0,query.limit).map(row=>{
        const anchor=LineCommentAnchorSchema.safeParse(commentSnapshot(row.anchor,65536)),revision=Number(row.revision);
        if(!anchor.success||anchor.data.projectId!==context.nativeProjectId||!IntakeIdSchema.safeParse(row.thread_id).success||!['open','resolved'].includes(row.status)||!Number.isSafeInteger(revision)||revision!==row.comment_count+row.event_count||!Number.isInteger(row.comment_count)||row.comment_count<1||row.comment_count>500||!Number.isInteger(row.event_count)||row.event_count<0||row.event_count>500)throw new LineCommentError('STORAGE_FAILED','thread header');
        return {threadId:row.thread_id,anchor:anchor.data,revision,status:row.status,createdAt:commentAt(row.created_at),updatedAt:commentAt(row.updated_at),commentCount:row.comment_count,eventCount:row.event_count};
      }),last=items.at(-1);
      return {items,nextCursor:rows.rows.length>query.limit&&last?{createdAt:last.createdAt,threadId:last.threadId}:null};
    });
  }
}
