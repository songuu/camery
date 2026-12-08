import type {Pool,PoolClient} from 'pg';
import type {z} from 'zod';
import type {VersionTransactionReceipt} from '@camery/versioning/node';
import type {ContinuityReviewHost} from '@camery/script/continuity/node';
import {ProjectApplicationError} from './intent-contracts.js';
import {projectCommandTransaction} from './project-command-transaction.js';
import {captureProjectCommand,projectCommandDigest,projectCommandJson} from './project-command-data.js';
import {CONTINUITY_JOURNAL_BYTES,CONTINUITY_RECEIPT_BYTES,ContinuityProjectIntentKeySchema,ContinuityProjectChangeKeySchema,ContinuityProjectIntentBodySchema,ContinuityProjectDecisionKeySchema,ContinuityProjectDecisionBodySchema} from './continuity-intent-contracts.js';
import type {ContinuityProjectIntent,ContinuityProjectDecision,ContinuityProjectReceipt} from './continuity-intent-contracts.js';
import {continuityScopeValues,continuityJournalDigest,continuityCandidateBusiness,continuityDecisionBusiness,continuityDecisionKey,continuityCandidateRecord,continuityDecisionRecord,continuityReceiptRecord,captureContinuityProjectIntent,captureContinuityProjectDecision} from './continuity-intent-codec.js';
import type {ContinuityJournalRow,ContinuityReceiptRow} from './continuity-intent-codec.js';
import {captureContinuityExecution,continuityExecutionProof,continuityActualReceipt,continuityPreparationExecution,continuityDecisionExecution} from './continuity-intent-receipts.js';

type QueryClient=Pick<PoolClient,'query'>;
type CandidateKey=z.infer<typeof ContinuityProjectIntentKeySchema>;
type ChangeKey=z.infer<typeof ContinuityProjectChangeKeySchema>;
type DecisionKey=z.infer<typeof ContinuityProjectDecisionKeySchema>;
const candidateFields='tenant_id,project_id,application_id,actor_kind,actor_key,ir_actor_id,ir_tenant_id,ir_project_id,change_id,snapshot_id,operation_id,source_candidate_id,preparation_digest,candidate_digest,review_digest,context_digest,command_digest,source_revision,episode_id,record,digest,business_digest,created_at';
const decisionFields='tenant_id,project_id,actor_kind,actor_key,ir_actor_id,request_id,ir_tenant_id,ir_project_id,source_candidate_id,change_id,record,digest,business_digest,created_at';
const capture=<S extends z.ZodType>(schema:S,value:unknown,operation:string)=>captureProjectCommand(schema,value,operation,CONTINUITY_JOURNAL_BYTES);
function known(error:unknown):error is ProjectApplicationError{try{return error instanceof ProjectApplicationError;}catch{return false;}}
async function safe<T>(operation:string,action:()=>Promise<T>):Promise<T>{try{return await action();}catch(error){if(known(error))throw error;throw new ProjectApplicationError('STORAGE_FAILED',operation);}}
function one<T>(rows:T[]):T|null{if(rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','continuity journal cardinality');return rows[0]??null;}

/** This journal owns no native transaction. Domain hooks establish proofs before its receipt writers run. */
export class PostgresContinuityProjectIntents{
  constructor(private readonly pool:Pool){}
  private transaction<T>(action:(client:PoolClient)=>Promise<T>):Promise<T>{return projectCommandTransaction(this.pool,'continuity journal',action);}
  private async candidate(client:QueryClient,key:CandidateKey):Promise<ContinuityProjectIntent|null>{const result=await client.query<ContinuityJournalRow>(`SELECT ${candidateFields} FROM camery_projects.continuity_candidate_intents WHERE tenant_id=$1 AND project_id=$2 AND application_id=$3`,[...continuityScopeValues(key.scope),key.applicationId]),row=one(result.rows);return row?continuityCandidateRecord(row,key):null;}
  private async change(client:QueryClient,key:ChangeKey):Promise<ContinuityProjectIntent|null>{const result=await client.query<ContinuityJournalRow>(`SELECT ${candidateFields} FROM camery_projects.continuity_candidate_intents WHERE tenant_id=$1 AND project_id=$2 AND change_id=$3`,[...continuityScopeValues(key.scope),key.changeId]),row=one(result.rows);return row?continuityCandidateRecord(row,key):null;}
  private async decision(client:QueryClient,key:DecisionKey):Promise<ContinuityProjectDecision|null>{const result=await client.query<ContinuityJournalRow>(`SELECT ${decisionFields} FROM camery_projects.continuity_decision_intents WHERE tenant_id=$1 AND project_id=$2 AND actor_kind=$3 AND actor_key=$4 AND request_id=$5`,[...continuityScopeValues(key.scope),key.actorKind,key.actorKey,key.requestId]),row=one(result.rows);return row?continuityDecisionRecord(row,key):null;}
  async findCandidate(input:unknown){const key=capture(ContinuityProjectIntentKeySchema,input,'continuity journal key');return safe('read continuity journal',()=>this.candidate(this.pool,key));}
  async candidateForChange(input:unknown){const key=capture(ContinuityProjectChangeKeySchema,input,'continuity change key');return safe('read continuity change journal',()=>this.change(this.pool,key));}
  async findDecision(input:unknown){const key=capture(ContinuityProjectDecisionKeySchema,input,'continuity decision key');return safe('read continuity decision journal',()=>this.decision(this.pool,key));}
  async putCandidate(input:unknown):Promise<ContinuityProjectIntent>{
    const body=capture(ContinuityProjectIntentBodySchema,input,'continuity frozen identities'),key={scope:body.scope,applicationId:body.applicationId},digest=continuityJournalDigest(body),business=continuityCandidateBusiness(body);
    return this.transaction(async client=>{
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['camery_projects:continuity-candidate',...continuityScopeValues(body.scope),body.applicationId])]);
      const previous=await this.candidate(client,key);if(previous){if(previous.businessDigest!==business)throw new ProjectApplicationError('CONFLICT','continuity command identity');return previous;}
      const result=await client.query<ContinuityJournalRow>(`INSERT INTO camery_projects.continuity_candidate_intents(tenant_id,project_id,application_id,actor_kind,actor_key,ir_actor_id,ir_tenant_id,ir_project_id,change_id,snapshot_id,operation_id,source_candidate_id,preparation_digest,candidate_digest,review_digest,context_digest,command_digest,source_revision,episode_id,record,digest,business_digest) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22) RETURNING ${candidateFields}`,[...continuityScopeValues(body.scope),body.applicationId,body.actor.kind,body.actor.key,body.actor.id,body.target.tenantId,body.target.projectId,body.changeId,body.snapshotId,body.operationId,body.source.command.candidateId,body.source.preparationDigest,body.source.candidateDigest,body.source.reviewDigest,body.source.contextDigest,body.commandDigest,body.expectation.expectedSnapshotRevision,body.source.command.episodeId,projectCommandJson(body,CONTINUITY_JOURNAL_BYTES),digest,business]);
      const row=one(result.rows);if(!row)throw new ProjectApplicationError('STORAGE_FAILED','insert continuity journal');const saved=continuityCandidateRecord(row,key);if(saved.digest!==digest)throw new ProjectApplicationError('STORAGE_FAILED','inserted continuity journal binding');return saved;
    });
  }
  async putDecision(input:unknown):Promise<ContinuityProjectDecision>{
    const body=capture(ContinuityProjectDecisionBodySchema,input,'continuity frozen decision'),key=continuityDecisionKey(body),digest=continuityJournalDigest(body),business=continuityDecisionBusiness(body);
    return this.transaction(async client=>{
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['camery_projects:continuity-decision',...continuityScopeValues(body.scope),body.actor.kind,body.actor.key,body.requestId])]);
      const previous=await this.decision(client,key);if(previous){if(previous.businessDigest!==business)throw new ProjectApplicationError('CONFLICT','continuity decision identity');return previous;}
      const result=await client.query<{tenant_id:string;project_id:string;candidate_id:string;formal_tenant_id:string;formal_project_id:string;change_id:string}>('SELECT tenant_id,project_id,candidate_id,formal_tenant_id,formal_project_id,change_id FROM camery_continuity.native_bindings WHERE formal_tenant_id=$1 AND formal_project_id=$2 AND change_id=$3',[body.target.tenantId,body.target.projectId,body.changeId]),owner=one(result.rows);
      if(!owner)throw new ProjectApplicationError('NOT_FOUND','continuity native decision owner');if(owner.tenant_id!==body.scope.tenantId||owner.project_id!==body.scope.projectId||owner.candidate_id!==body.sourceKey.candidateId||owner.formal_tenant_id!==body.target.tenantId||owner.formal_project_id!==body.target.projectId||owner.change_id!==body.changeId)throw new ProjectApplicationError('STORAGE_FAILED','continuity decision source binding');
      const inserted=await client.query<ContinuityJournalRow>(`INSERT INTO camery_projects.continuity_decision_intents(tenant_id,project_id,actor_kind,actor_key,ir_actor_id,request_id,ir_tenant_id,ir_project_id,source_candidate_id,change_id,record,digest,business_digest) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13) RETURNING ${decisionFields}`,[...continuityScopeValues(body.scope),body.actor.kind,body.actor.key,body.actor.id,body.requestId,body.target.tenantId,body.target.projectId,body.sourceKey.candidateId,body.changeId,projectCommandJson(body,CONTINUITY_JOURNAL_BYTES),digest,business]);
      const row=one(inserted.rows);if(!row)throw new ProjectApplicationError('STORAGE_FAILED','insert continuity decision');const saved=continuityDecisionRecord(row,key);if(saved.digest!==digest)throw new ProjectApplicationError('STORAGE_FAILED','inserted continuity decision binding');return saved;
    });
  }
  private async preparation(client:QueryClient,intent:ContinuityProjectIntent):Promise<ContinuityProjectReceipt|null>{const result=await client.query<ContinuityReceiptRow>('SELECT tenant_id,project_id,application_id,record,digest,intent_digest FROM camery_projects.continuity_candidate_receipts WHERE tenant_id=$1 AND project_id=$2 AND application_id=$3',[...continuityScopeValues(intent.scope),intent.applicationId]),row=one(result.rows);return row?continuityReceiptRecord(row,intent):null;}
  private async decisionReceipt(client:QueryClient,intent:ContinuityProjectDecision):Promise<ContinuityProjectReceipt|null>{const result=await client.query<ContinuityReceiptRow>('SELECT tenant_id,project_id,actor_kind,actor_key,request_id,record,digest,intent_digest FROM camery_projects.continuity_decision_receipts WHERE tenant_id=$1 AND project_id=$2 AND actor_kind=$3 AND actor_key=$4 AND request_id=$5',[...continuityScopeValues(intent.scope),intent.actor.kind,intent.actor.key,intent.requestId]),row=one(result.rows);return row?continuityReceiptRecord(row,intent):null;}
  async readPreparationReceipt(input:unknown){const key=capture(ContinuityProjectIntentKeySchema,input,'continuity preparation key');return safe('read continuity preparation receipt',async()=>{const intent=await this.candidate(this.pool,key);return intent?this.preparation(this.pool,intent):null;});}
  async readDecisionReceipt(input:unknown){const key=capture(ContinuityProjectDecisionKeySchema,input,'continuity decision receipt key');return safe('read continuity decision receipt',async()=>{const intent=await this.decision(this.pool,key);return intent?this.decisionReceipt(this.pool,intent):null;});}
  preparationReceiptWriter(input:ContinuityProjectIntent,executionInput:unknown,host:ContinuityReviewHost):VersionTransactionReceipt{
    const intent=captureContinuityProjectIntent(input),execution=captureContinuityExecution(executionInput),request=execution.mapping.request;
    return async(client,result,context)=>safe('write continuity preparation receipt',async()=>{
      continuityPreparationExecution(intent,execution,result,context);await continuityExecutionProof(client,intent,execution,host);const receipt=continuityActualReceipt(intent.changeId,intent.target,request,result),digest=projectCommandDigest({intentDigest:intent.digest,receipt},CONTINUITY_RECEIPT_BYTES);
      await client.query('INSERT INTO camery_projects.continuity_candidate_receipts(tenant_id,project_id,application_id,intent_digest,record,digest) VALUES($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT DO NOTHING',[...continuityScopeValues(intent.scope),intent.applicationId,intent.digest,projectCommandJson(receipt,CONTINUITY_RECEIPT_BYTES),digest]);
      const saved=await this.preparation(client,intent);if(!saved||projectCommandDigest(saved,CONTINUITY_RECEIPT_BYTES)!==projectCommandDigest(receipt,CONTINUITY_RECEIPT_BYTES))throw new ProjectApplicationError('CONFLICT','continuity immutable preparation receipt');
    });
  }
  decisionReceiptWriter(input:ContinuityProjectDecision,executionInput:unknown,host:ContinuityReviewHost):VersionTransactionReceipt{
    const intent=captureContinuityProjectDecision(input),execution=captureContinuityExecution(executionInput),request=execution.mapping.request;
    return async(client,result,context)=>safe('write continuity decision receipt',async()=>{
      const receipt=continuityActualReceipt(intent.changeId,intent.target,request,result);continuityDecisionExecution(intent,execution,receipt,context);await continuityExecutionProof(client,intent,execution,host);
      await client.query('INSERT INTO camery_projects.continuity_decision_receipts(tenant_id,project_id,actor_kind,actor_key,request_id,intent_digest,record,digest) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8) ON CONFLICT DO NOTHING',[...continuityScopeValues(intent.scope),intent.actor.kind,intent.actor.key,intent.requestId,intent.digest,projectCommandJson(receipt,CONTINUITY_RECEIPT_BYTES),projectCommandDigest({intentDigest:intent.digest,receipt},CONTINUITY_RECEIPT_BYTES)]);
      const saved=await this.decisionReceipt(client,intent);if(!saved)throw new ProjectApplicationError('STORAGE_FAILED','continuity decision receipt insertion');
      const historical=context.operation==='adopt'&&context.replayed&&saved.status==='adopted'&&receipt.status==='adopted'&&saved.issues.length===0&&receipt.issues.length===0&&projectCommandDigest(saved.adoption,CONTINUITY_RECEIPT_BYTES)===projectCommandDigest(receipt.adoption,CONTINUITY_RECEIPT_BYTES);
      if(projectCommandDigest(saved,CONTINUITY_RECEIPT_BYTES)!==projectCommandDigest(receipt,CONTINUITY_RECEIPT_BYTES)&&!historical)throw new ProjectApplicationError('CONFLICT','continuity immutable decision receipt');
    });
  }
}
