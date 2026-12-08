import type {Pool} from 'pg';
import {z} from 'zod';
import {Id,Hash} from '@camery/script/contracts';
import {ScreenplayError} from '@camery/script/screenplay';
import {captureProjectCommand} from './projects/project-command-data.js';
import {encodeReadCursor,decodeReadCursor} from './projects/read-cursor.js';

export const ScreenplayCatalogScopeSchema=z.strictObject({tenantId:Id,projectId:Id});
const Query=ScreenplayCatalogScopeSchema.extend({cursor:z.string().min(1).max(4096).optional(),authorId:Id.optional()});
export type ScreenplayCatalogQuery=z.infer<typeof Query>;
export const ScreenplayRunSummarySchema=z.strictObject({runId:Id,runDigest:Hash});
export type ScreenplayRunSummary=z.infer<typeof ScreenplayRunSummarySchema>;
export const ScreenplayRunPageSchema=z.strictObject({items:z.array(ScreenplayRunSummarySchema).max(20),nextCursor:z.string().min(1).max(4096).nullable()});
export interface ScreenplayCatalogReader{list(query:ScreenplayCatalogQuery):Promise<z.infer<typeof ScreenplayRunPageSchema>>}
const Row=z.strictObject({tenant_id:Id,project_id:Id,run_id:Id,digest:Hash}),position=z.strictObject({runId:Id});

/** Discovery metadata only. The original store still resolves and validates each complete run before dispatch. */
export class PostgresScreenplayCatalog implements ScreenplayCatalogReader{
  constructor(private readonly pool:Pool){}
  async list(input:ScreenplayCatalogQuery){
    const query=captureProjectCommand(Query,input,'screenplay catalog query',8192),binding={kind:'screenplay-generation-runs',tenantId:query.tenantId,projectId:query.projectId,...(query.authorId===undefined?{}:{authorId:query.authorId})},cursor=query.cursor?decodeReadCursor(binding,query.cursor,position):null;
    try{
      // Generation v1 has no created_at column. Stable keyset order uses its real immutable run identity.
      const rows=await this.pool.query('SELECT tenant_id,project_id,run_id,digest FROM camery_screenplay.generation_runs WHERE tenant_id=$1 AND project_id=$2 AND ($3::text IS NULL OR run_id COLLATE "C">$3::text COLLATE "C") AND ($4::text IS NULL OR record->>\'authorId\'=$4::text) ORDER BY run_id COLLATE "C" ASC LIMIT 21',[query.tenantId,query.projectId,cursor?.runId??null,query.authorId??null]);
      if(rows.rows.length>21)throw new Error();let previous=cursor?.runId??'';
      const captured=rows.rows.map(raw=>{const row=captureProjectCommand(Row,raw,'screenplay catalog row',4096);if(row.tenant_id!==query.tenantId||row.project_id!==query.projectId||row.run_id<=previous)throw new Error();previous=row.run_id;return {runId:row.run_id,runDigest:row.digest};});
      const items=captured.slice(0,20),last=items.at(-1);
      return captureProjectCommand(ScreenplayRunPageSchema,{items,nextCursor:captured.length>20&&last?encodeReadCursor(binding,{runId:last.runId}):null},'screenplay catalog response',32768);
    }catch{throw new ScreenplayError('STORAGE_FAILED','screenplay generation catalog','storage');}
  }
}
