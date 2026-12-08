import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {AppearanceRecognitionTaskReferenceSchema} from '@camery/ir/appearance-recognition-run';
import {AppearanceRecognitionReviewCommandSchema,APPEARANCE_REVIEW_COMMAND_BYTES} from '@camery/ir/appearance-recognition-review';
import {captureProjectCommand,projectCommandJson} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {PostgresAppearanceRecognitionRead} from './appearance-recognition-read.js';
import {AppearanceReviewKeySchema,APPEARANCE_REVIEW_RECORD_BYTES,appearanceReviewDigest as hash,captureAppearanceReviewRecord,createAppearanceReviewRecord,type AppearanceReviewKey} from './appearance-review-record.js';

const Request=z.strictObject({command:AppearanceRecognitionReviewCommandSchema,createdAt:z.iso.datetime({precision:3})});
type Row={tenant_id:string;project_key:string;run_id:string;run_digest:string;generated_digest:string;review_id:string;subject_id:string;ir_author_id:string;ir_tenant_id:string;ir_project_id:string;source_digest:string;command_digest:string;review_digest:string;record_digest:string;created_at:Date|string;record:unknown};
const columns='tenant_id,project_key,run_id,run_digest,generated_digest,review_id,subject_id,ir_author_id,ir_tenant_id,ir_project_id,source_digest,command_digest,review_digest,record_digest,created_at,record';
async function selected(client:Pick<PoolClient,'query'>,key:AppearanceReviewKey){
  const r=key.reference,result=await client.query<Row>(`SELECT ${columns} FROM camery_appearance.recognition_reviews WHERE tenant_id=$1 AND project_key=$2 AND review_id=$3`,[r.tenantId,r.projectKey,key.reviewId]);
  if(result.rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','appearance duplicate human review');const row=result.rows[0];if(!row)return null;
  if(row.subject_id!==r.subjectId||row.ir_author_id!==r.authorId||row.ir_tenant_id!==r.nativeTenantId||row.ir_project_id!==r.nativeProjectId)throw new ProjectApplicationError('NOT_FOUND','appearance original human reviewer');
  if(row.run_id!==r.runId||row.run_digest!==r.runDigest)throw new ProjectApplicationError('CONFLICT','appearance review identity already belongs to another original run');
  const record=captureAppearanceReviewRecord(row.record,key),receipt=record.receipt,at=row.created_at instanceof Date?row.created_at.toISOString():row.created_at;
  if(row.tenant_id!==r.tenantId||row.project_key!==r.projectKey||row.review_id!==key.reviewId||row.run_id!==r.runId||row.run_digest!==r.runDigest||row.generated_digest!==receipt.generatedDigest||row.source_digest!==receipt.sourceDigest||row.command_digest!==receipt.commandDigest||row.review_digest!==receipt.reviewDigest||row.record_digest!==record.recordDigest||at!==receipt.createdAt)throw new ProjectApplicationError('STORAGE_FAILED','appearance human review stored metadata');return record;
}
/** Closed immutable original on the caller's client; no checkout or transaction lifecycle. */
export async function readAppearanceReviewInTransaction(client:PoolClient,input:AppearanceReviewKey){return selected(client,captureProjectCommand(AppearanceReviewKeySchema,input,'appearance supplied-client original review',8192));}
/** Immutable human decisions, independent of generation flags. No model, budget or native write. */
export class PostgresAppearanceReviewStore{
  private readonly tenantId:string;
  private readonly source:PostgresAppearanceRecognitionRead;
  constructor(private readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema.shape.tenantId,tenantId,'appearance review configured tenant',1024);this.source=new PostgresAppearanceRecognitionRead(pool,this.tenantId);}
  private key(input:unknown){const key=captureProjectCommand(AppearanceReviewKeySchema,input,'appearance human review key',8192);if(key.reference.tenantId!==this.tenantId)throw new ProjectApplicationError('NOT_FOUND','appearance configured human review tenant');return key;}
  async find(input:AppearanceReviewKey){const key=this.key(input);try{return await selected(this.pool,key);}catch(problem){if(problem instanceof ProjectApplicationError)throw problem;throw new ProjectApplicationError('STORAGE_FAILED','appearance human review read');}}
  async review(input:z.infer<typeof Request>){
    const request=captureProjectCommand(Request,input,'appearance complete human review request',APPEARANCE_REVIEW_COMMAND_BYTES+4096),command=request.command,key=this.key({reference:command.reference,reviewId:command.reviewId}),r=key.reference,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
    try{return await projectCommandTransaction(this.pool,'appearance immutable human review',async client=>{
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['camery_appearance_review:'+hash({tenantId:r.tenantId,projectKey:r.projectKey,reviewId:key.reviewId})]);
      const original=await selected(client,key);if(original){if(original.receipt.commandDigest!==hash(command))throw new ProjectApplicationError('CONFLICT','appearance original human review command changed');return original;}
      const actual=await this.source.readForReviewInTransaction(client,r,controller.signal),record=createAppearanceReviewRecord(actual.record,actual.candidate,command,request.createdAt),receipt=record.receipt;controller.signal.throwIfAborted();
      await client.query('INSERT INTO camery_appearance.recognition_reviews('+columns+') VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb)',[r.tenantId,r.projectKey,r.runId,r.runDigest,receipt.generatedDigest,key.reviewId,r.subjectId,r.authorId,r.nativeTenantId,r.nativeProjectId,receipt.sourceDigest,receipt.commandDigest,receipt.reviewDigest,record.recordDigest,receipt.createdAt,projectCommandJson(record,APPEARANCE_REVIEW_RECORD_BYTES)]);
      const saved=await selected(client,key);if(!saved||saved.recordDigest!==record.recordDigest)throw new ProjectApplicationError('STORAGE_FAILED','appearance human review readback');controller.signal.throwIfAborted();return saved;
    });}finally{clearTimeout(timer);}
  }
}
