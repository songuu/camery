import type {Pool} from 'pg';
import {z} from 'zod';
import {StableId} from '@camery/ir';
import {SharedCandidateCatalogQuerySchema,SharedCandidateCatalogPageSchema,SharedCandidateSummarySchema,SharedCandidateSourceKindSchema} from '@camery/ir/shared-candidates';
import type {SharedCandidateSourceKind,SharedCandidateSummary} from '@camery/ir/shared-candidates';
import {ProjectIdentityScopeSchema} from './contracts.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand} from './project-command-data.js';
import {encodeReadCursor,decodeReadCursor} from './read-cursor.js';

const stable=StableId.refine(value=>value.length===26),target=z.strictObject({tenantId:stable,projectId:stable});
const integer=z.union([z.number(),z.string().regex(/^(0|[1-9][0-9]*)$(?![\s\S])/).transform(Number)]).pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));
const revision=integer.pipe(z.number().min(1));
const context=z.strictObject({scope:ProjectIdentityScopeSchema,target,subjectId:ProjectIdentityScopeSchema.shape.projectId,enabledSources:z.array(SharedCandidateSourceKindSchema).max(5)});
const Query=SharedCandidateCatalogQuerySchema.extend(context.shape),Lookup=context.extend({candidateId:stable,expectedSnapshotRevision:z.number().int().positive(),expectedWriteVersion:z.number().int().positive()});
type Context=z.infer<typeof context>;
type Query=z.infer<typeof Query>;
export interface SharedCandidateCatalogContext{scope:Context['scope'];target:Context['target'];subjectId:string;enabledSources:readonly SharedCandidateSourceKind[]}
export type SharedCandidateCatalogInput=SharedCandidateCatalogContext&z.input<typeof SharedCandidateCatalogQuerySchema>;
export type SharedCandidateLookupInput=SharedCandidateCatalogContext&{candidateId:string;expectedSnapshotRevision:number;expectedWriteVersion:number};
const storedContext=z.strictObject({tenant_id:z.string(),project_id:z.string(),ir_tenant_id:stable,ir_project_id:stable,snapshot_revision:revision,write_version:revision});
const Header=storedContext.extend({change_id:stable,owner_count:integer,consistent:z.literal(true),application_id:z.string().nullable(),source_kind:SharedCandidateSourceKindSchema,source_key:z.string().nullable(),run_id:z.string().nullable(),status:SharedCandidateSummarySchema.shape.status,author_id:stable,author_key:z.string().nullable(),created_at:z.string().nullable(),base_revision:revision,operation_count:integer.nullable(),atomic_unit:z.enum(['change','project','episode','ledger_snapshot']).nullable(),scope_kind:z.enum(['project','episode','scene']).nullable(),scope_id:stable.nullable()});
const Result=storedContext.extend({conflicts:integer,total:integer,catalog_digest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),anchor_valid:z.boolean(),items:z.array(z.unknown()).max(201)});
const capture=<S extends z.ZodType>(schema:S,value:unknown)=>captureProjectCommand(schema,value,'shared candidate catalog input',16384);
function failed():never{throw new ProjectApplicationError('STORAGE_FAILED','shared candidate catalog facts');}

/** One SQL statement binds all owners, filtered totals and page rows to the same native head. No source body grants are needed. */
export class PostgresSharedCandidateCatalog{
  constructor(private readonly pool:Pool){}
  private binding(query:Query){return {kind:'shared-candidate-catalog',scope:query.scope,target:query.target,subjectId:query.subjectId,sourceKind:query.sourceKind??null,runId:query.runId??null,enabledSources:[...new Set(query.enabledSources)].sort(),snapshotRevision:query.expectedSnapshotRevision,writeVersion:query.expectedWriteVersion};}
  private scope(row:z.infer<typeof storedContext>,query:Context){if(row.tenant_id!==query.scope.tenantId||row.project_id!==query.scope.projectId||row.ir_tenant_id!==query.target.tenantId||row.ir_project_id!==query.target.projectId)failed();}
  private async read(query:Query,last:string|null,candidateId:string|null){
    try{
      const result=await this.pool.query(`WITH scoped AS MATERIALIZED (
        SELECT tenant_id,project_id,ir_tenant_id,ir_project_id,change_id,snapshot_revision,write_version,owner_count,source_kind,source_key,run_id,application_id,status,author_id,author_key,created_at,base_revision,operation_count,atomic_unit,scope_kind,scope_id,consistent FROM camery_projects.shared_candidate_headers WHERE tenant_id=$1 AND project_id=$2 AND ir_tenant_id=$3 AND ir_project_id=$4
      ), filtered AS (
        SELECT * FROM scoped WHERE ($5::text IS NULL OR source_kind=$5) AND ($6::text IS NULL OR run_id=$6) AND ($7::text IS NULL OR change_id=$7)
      ), page AS (
        SELECT * FROM filtered WHERE ($8::text IS NULL OR change_id COLLATE "C" < $8 COLLATE "C") ORDER BY change_id COLLATE "C" DESC LIMIT $9
      ) SELECT p.tenant_id,p.project_id,p.ir_tenant_id,p.ir_project_id,p.snapshot_revision,p.write_version,
        (SELECT pg_catalog.count(*) FROM scoped WHERE owner_count>1 OR consistent IS NOT TRUE) AS conflicts,
        (SELECT pg_catalog.count(*) FROM filtered) AS total,
        (SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(COALESCE(pg_catalog.string_agg(pg_catalog.to_jsonb(scoped)::text,E'\\n' ORDER BY change_id COLLATE "C" DESC),''),'UTF8')),'hex') FROM scoped) AS catalog_digest,
        ($8::text IS NULL OR EXISTS(SELECT 1 FROM filtered WHERE change_id=$8)) AS anchor_valid,
        COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page) ORDER BY change_id COLLATE "C" DESC) FROM page),'[]'::pg_catalog.jsonb) AS items
      FROM camery_projects.shared_candidate_projects p WHERE p.tenant_id=$1 AND p.project_id=$2 AND p.ir_tenant_id=$3 AND p.ir_project_id=$4`,[query.scope.tenantId,query.scope.projectId,query.target.tenantId,query.target.projectId,query.sourceKind??null,query.runId??null,candidateId,last,(query.limit??20)+1]);
      if(!result.rows.length)throw new ProjectApplicationError('NOT_FOUND','shared candidate native project');if(result.rows.length!==1)failed();
      const row=Result.parse(result.rows[0]);this.scope(row,query);
      if(row.snapshot_revision!==query.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','shared candidate catalog head');
      if(row.write_version!==query.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','shared candidate catalog head');
      if(row.conflicts||row.items.length>(query.limit??20)+1||row.items.length>row.total)failed();if(!row.anchor_valid)throw new ProjectApplicationError('INVALID_INPUT','shared candidate catalog anchor');let previous=last;
      const items=row.items.map(value=>{
        const header=Header.parse(value);this.scope(header,query);
        if(header.snapshot_revision!==row.snapshot_revision||header.write_version!==row.write_version||header.owner_count>1||previous!==null&&header.change_id>=previous||candidateId!==null&&header.change_id!==candidateId||query.sourceKind!==undefined&&header.source_kind!==query.sourceKind||query.runId!==undefined&&header.run_id!==query.runId)failed();previous=header.change_id;
        const managed=header.owner_count===1;
        if(!managed&&(header.application_id!==null||header.author_key!==null||header.created_at!==null||header.atomic_unit!==null||header.scope_kind!==null||header.scope_id!==null))failed();
        if(header.atomic_unit===null?(header.scope_kind!==null||header.scope_id!==null):(header.scope_kind===null||header.scope_id===null))failed();
        return SharedCandidateSummarySchema.parse({contractVersion:2,projectKey:query.scope.projectId,candidateId:header.change_id,applicationId:header.application_id,managed,status:header.status,authorId:header.author_id,authorKey:header.author_key,createdAt:header.created_at,baseRevision:header.base_revision,operationCount:header.operation_count,source:{kind:header.source_kind,sourceKey:header.source_key,runId:header.run_id,state:'unchecked'},atomicScope:header.atomic_unit===null?null:{unit:header.atomic_unit,scope:{kind:header.scope_kind,id:header.scope_id}}});
      });return {row,items};
    }catch(error){let known=false;try{known=error instanceof ProjectApplicationError;}catch{/* Opaque database exceptions never provide public diagnostics. */}if(known)throw error;return failed();}
  }
  async list(input:SharedCandidateCatalogInput){
    const query=capture(Query,input),binding=this.binding(query),position=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({last:stable,digest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/)})):null;
    const {row,items}=await this.read(query,position?.last??null,null),selected=items.slice(0,query.limit??20),last=selected.at(-1);
    if(position&&position.digest!==row.catalog_digest)throw new ProjectApplicationError('CONFLICT','shared candidate catalog changed');
    return captureProjectCommand(SharedCandidateCatalogPageSchema,{contractVersion:2,projectKey:query.scope.projectId,projectId:query.target.projectId,snapshotRevision:row.snapshot_revision,writeVersion:row.write_version,total:row.total,items:selected,nextCursor:items.length>selected.length&&last?encodeReadCursor(binding,{last:last.candidateId,digest:row.catalog_digest}):null},'shared candidate catalog response',982784);
  }
  async find(input:SharedCandidateLookupInput):Promise<SharedCandidateSummary|null>{
    const value=capture(Lookup,input),{candidateId,...query}=value,{items}=await this.read({...query,limit:1},null,candidateId);if(items.length>1)failed();return items[0]??null;
  }
}
