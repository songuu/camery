import type {Pool} from 'pg';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {EditorialKindSchema} from '@camery/ir/editorial-review';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';

const Query=z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,kind:EditorialKindSchema,afterRunId:IntakeIdSchema.optional()});
const Item=z.strictObject({runId:IntakeIdSchema,runDigest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/)});
export const EditorialCatalogSliceSchema=z.strictObject({items:z.array(Item).max(20),nextAfterRunId:IntakeIdSchema.nullable()});
export interface EditorialRunCatalogReader {list(input:z.infer<typeof Query>):Promise<z.infer<typeof EditorialCatalogSliceSchema>>}
const Row=z.strictObject({tenant_id:IntakeIdSchema,project_id:IntakeIdSchema,run_id:IntakeIdSchema,digest:Item.shape.runDigest});

/** Discover immutable identities only; source integrity, report state and currentness require the original reader. */
export class PostgresEditorialRunCatalog implements EditorialRunCatalogReader {
  constructor(private readonly pool:Pool){}
  async list(input:z.infer<typeof Query>){
    const command=captureProjectCommand(Query,input,'editorial run catalog query',8192);
    // Both v1 tables have a real composite identity, but no created_at column. Do not invent recency from runId.
    const table=command.kind==='quality'?'camery_quality.runs':'camery_compliance.runs';
    try{
      const result=await this.pool.query(`SELECT tenant_id,project_id,run_id,digest FROM ${table} WHERE tenant_id=$1 AND project_id=$2 AND ($3::text IS NULL OR run_id COLLATE "C">$3::text COLLATE "C") ORDER BY run_id COLLATE "C" ASC LIMIT 21`,[command.tenantId,command.projectId,command.afterRunId??null]);
      if(!Array.isArray(result.rows)||result.rows.length>21)throw new Error();
      let previous=command.afterRunId??'';
      const rows=result.rows.map(raw=>{const row=captureProjectCommand(Row,raw,'editorial run catalog row',4096);if(row.tenant_id!==command.tenantId||row.project_id!==command.projectId||row.run_id<=previous)throw new Error();previous=row.run_id;return {runId:row.run_id,runDigest:row.digest};});
      const items=rows.slice(0,20),last=items.at(-1);
      return captureProjectCommand(EditorialCatalogSliceSchema,{items,nextAfterRunId:rows.length>20&&last?last.runId:null},'editorial run catalog slice',32768);
    }catch{throw new ProjectApplicationError('STORAGE_FAILED','editorial run catalog');}
  }
}
