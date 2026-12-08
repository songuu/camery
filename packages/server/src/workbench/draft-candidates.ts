import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {StableId} from '@camery/ir';
import {WorkbenchDraftRevisionSchema} from '@camery/ir/workbench-draft';
import {WorkbenchDraftCandidateLinkSchema,WorkbenchDraftCandidateQuerySchema,WorkbenchDraftCandidatePageSchema,WorkbenchDraftCandidateSubmitSchema,type WorkbenchDraftCandidateSubmit,type WorkbenchDraftCandidateQuery,type WorkbenchDraftCandidateLink} from '@camery/ir/workbench-draft-candidate';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {CandidateIntent} from '../projects/intent-contracts.js';
import {encodeReadCursor,decodeReadCursor} from '../projects/read-cursor.js';
import {DraftAuthoritySchema,draftCapture,draftDigest,WorkbenchDraftError,type DraftAuthority} from './draft-data.js';
import {draftTransaction} from './draft-transaction.js';
import type {PostgresWorkbenchDraftStore} from './draft-store.js';

const values=(scope:DraftAuthority)=>[scope.ownerScope.tenantId,scope.ownerScope.projectId,scope.ownerScope.authorId];
type Row={native_tenant_id:string;native_project_id:string;draft_id:string;draft_revision:string;application_id:string;candidate_id:string;record:unknown;record_digest:string};
const columns='native_tenant_id,native_project_id,draft_id,draft_revision::text,application_id,candidate_id,record,record_digest';
const Position=z.strictObject({highWater:z.union([z.literal('0'),WorkbenchDraftRevisionSchema]),before:WorkbenchDraftRevisionSchema});
function link(row:Row,scope:DraftAuthority):WorkbenchDraftCandidateLink{try{const value=draftCapture(WorkbenchDraftCandidateLinkSchema,row.record,8192);if(!jsonEqual(value.ownerScope,scope.ownerScope)||!jsonEqual(value.target,scope.target)||row.native_tenant_id!==scope.target.tenantId||row.native_project_id!==scope.target.projectId||row.draft_id!==value.origin.draftId||row.draft_revision!==value.origin.draftRevision||row.application_id!==value.submit.applicationId||row.candidate_id!==value.candidateId||draftDigest(value,8192)!==row.record_digest)throw new Error('candidate link binding');return value;}catch{throw new WorkbenchDraftError('STORAGE_FAILED','stored draft candidate link');}}
async function find(client:Pick<PoolClient,'query'>,scope:DraftAuthority,key:string){const result=await client.query<Row>(`SELECT ${columns} FROM camery_workbench.draft_candidate_links WHERE tenant_id=$1 AND project_id=$2 AND author_id=$3 AND application_id=$4`,[...values(scope),key]);if(result.rows.length>1)throw new WorkbenchDraftError('STORAGE_FAILED','duplicate draft candidate link');return result.rows[0]?link(result.rows[0],scope):null;}
/** This ledger is registered only inside the existing candidate-intent transaction, never in a second commit. */
export class PostgresWorkbenchDraftCandidates{
  constructor(private readonly pool:Pool,private readonly drafts:Pick<PostgresWorkbenchDraftStore,'readInTransaction'>){}
  async register(client:PoolClient,authority:DraftAuthority,commandInput:WorkbenchDraftCandidateSubmit,intent:CandidateIntent){
    const scope=draftCapture(DraftAuthoritySchema,authority,4096),command=draftCapture(WorkbenchDraftCandidateSubmitSchema,commandInput,4096),origin=intent.source.kind==='manual'?intent.source.authorDraft:undefined;
    if(!origin||intent.actor.kind!=='user'||intent.actor.key!==scope.ownerScope.authorId||intent.scope.tenantId!==scope.ownerScope.tenantId||intent.scope.projectId!==scope.ownerScope.projectId||!jsonEqual(intent.target,scope.target)||intent.applicationId!==command.applicationId||origin.draftId!==command.draftId||origin.draftRevision!==command.expectedDraftRevision||origin.bodyDigest!==command.bodyDigest||intent.expectation.expectedSnapshotRevision!==command.expectedSnapshotRevision||intent.expectation.expectedWriteVersion!==command.expectedWriteVersion)throw new WorkbenchDraftError('INVALID_INPUT','trusted draft candidate registration');
    await client.query("SET LOCAL lock_timeout='5s'");await client.query("SET LOCAL statement_timeout='30s'");await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1,0))',[draftDigest(scope.ownerScope)]);
    const existing=await find(client,scope,command.applicationId);if(existing){if(existing.candidateId!==intent.changeId||existing.commandDigest!==intent.commandDigest||!jsonEqual(existing.submit,command))throw new WorkbenchDraftError('IDEMPOTENCY_CONFLICT','draft candidate registration key');return existing;}
    const draft=await this.drafts.readInTransaction(client,scope,command.draftId);if(!draft)throw new WorkbenchDraftError('NOT_FOUND','original candidate author draft');
    if(draft.archivedAt!==null)throw new WorkbenchDraftError('DRAFT_ARCHIVED','archived draft cannot create a new candidate');
    const compensation=intent.source.kind==='manual'?intent.source.compensation:undefined;
    if(!jsonEqual(draft.kind==='content'?draft.origin??null:null,compensation??null))throw new WorkbenchDraftError('DRAFT_CONFLICT','complete immutable compensation origin must follow the original author draft');
    if(draft.draftRevision!==command.expectedDraftRevision||draft.bodyDigest!==command.bodyDigest||draft.body.kind!==origin.bodyKind||draft.base.projectId!==command.expectedProjectId||draft.base.snapshotRevision!==command.expectedSnapshotRevision||draft.base.writeVersion!==command.expectedWriteVersion)throw new WorkbenchDraftError('DRAFT_CONFLICT','exact draft revision and source before candidate registration');
    const value=draftCapture(WorkbenchDraftCandidateLinkSchema,{contractVersion:1,ownerScope:scope.ownerScope,target:scope.target,origin,submit:command,candidateId:intent.changeId,commandDigest:intent.commandDigest,createdAt:intent.createdAt},8192);
    await client.query('INSERT INTO camery_workbench.draft_candidate_links(tenant_id,project_id,author_id,native_tenant_id,native_project_id,draft_id,draft_revision,application_id,candidate_id,record,record_digest) VALUES($1,$2,$3,$4,$5,$6,$7::bigint,$8,$9,$10::jsonb,$11)',[...values(scope),scope.target.tenantId,scope.target.projectId,command.draftId,command.expectedDraftRevision,command.applicationId,intent.changeId,JSON.stringify(value),draftDigest(value,8192)]);return value;
  }
  async lookup(authority:DraftAuthority,key:string){const scope=draftCapture(DraftAuthoritySchema,authority,4096),applicationId=draftCapture(WorkbenchDraftCandidateSubmitSchema.shape.applicationId,key,256);try{return await find(this.pool,scope,applicationId);}catch(problem){if(problem instanceof WorkbenchDraftError)throw problem;throw new WorkbenchDraftError('STORAGE_FAILED','lookup draft candidate link');}}
  async list(authority:DraftAuthority,id:string,input:WorkbenchDraftCandidateQuery){const scope=draftCapture(DraftAuthoritySchema,authority,4096),draftId=draftCapture(StableId,id,256),query=draftCapture(WorkbenchDraftCandidateQuerySchema,input,8192),limit=query.limit??20,binding={kind:'draft-candidates',scope,draftId};const position=query.cursor?decodeReadCursor(binding,query.cursor,Position):null;
    return draftTransaction(this.pool,draftDigest(scope.ownerScope),async client=>{const highWater=position?.highWater??(await client.query<{fence:string}>('SELECT COALESCE(max(discovery_sequence),0)::text AS fence FROM camery_workbench.draft_candidate_links WHERE tenant_id=$1 AND project_id=$2 AND author_id=$3 AND draft_id=$4',[...values(scope),draftId])).rows[0]!.fence;
      const result=await client.query<Row&{sequence:string}>(`SELECT ${columns},discovery_sequence::text AS sequence FROM camery_workbench.draft_candidate_links WHERE tenant_id=$1 AND project_id=$2 AND author_id=$3 AND draft_id=$4 AND discovery_sequence<=$5::bigint AND ($6::bigint IS NULL OR discovery_sequence<$6::bigint) ORDER BY discovery_sequence DESC LIMIT $7`,[...values(scope),draftId,highWater,position?.before??null,limit+1]),rows=result.rows.slice(0,limit),items=rows.map(row=>link(row,scope)),last=rows.at(-1);
      return draftCapture(WorkbenchDraftCandidatePageSchema,{contractVersion:1,ownerScope:scope.ownerScope,target:scope.target,draftId,items,nextCursor:result.rows.length>items.length&&last?encodeReadCursor(binding,{highWater,before:last.sequence}):null},131072);
    });
  }
}
