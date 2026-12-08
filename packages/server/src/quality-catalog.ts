import type {Pool} from 'pg';
import {z} from 'zod';
import {QualityKeySchema,QualityBatchAddressSchema} from '@camery/script/quality/node';
import {QualityError} from '@camery/script/quality';
import {captureProjectCommand} from './projects/project-command-data.js';

const Query=QualityKeySchema.extend({cycle:QualityBatchAddressSchema.shape.cycle,phase:QualityBatchAddressSchema.shape.phase});
const Count=z.string().regex(/^(0|[1-9][0-9]{0,4})$(?![\s\S])/).transform(Number).pipe(z.int().min(0).max(8192));
const Row=z.strictObject({recorded:Count,first_index:z.int().min(0).max(8191).nullable(),last_index:z.int().min(0).max(8191).nullable()});
export interface QualityStageCoverageReader {read(input:z.infer<typeof Query>):Promise<{recorded:number;firstIndex:number|null;lastIndex:number|null}>}

/** Count metadata only. The original completeStage replays every actual result before writing a proof. */
export class PostgresQualityStageCoverage implements QualityStageCoverageReader {
  constructor(private readonly pool:Pool){}
  async read(input:z.infer<typeof Query>){
    const key=captureProjectCommand(Query,input,'quality stage coverage query',4096);
    try{
      const result=await this.pool.query('SELECT count(*)::text AS recorded,min(batch_index) AS first_index,max(batch_index) AS last_index FROM camery_quality.batches WHERE tenant_id=$1 AND project_id=$2 AND run_id=$3 AND cycle=$4 AND phase=$5',[key.tenantId,key.projectId,key.runId,key.cycle,key.phase]);
      if(result.rows.length!==1)throw new Error();const row=captureProjectCommand(Row,result.rows[0],'quality stage coverage row',4096);
      if(row.recorded===0?(row.first_index!==null||row.last_index!==null):row.first_index===null||row.last_index===null||row.last_index<row.first_index)throw new Error();
      return Object.freeze({recorded:row.recorded,firstIndex:row.first_index,lastIndex:row.last_index});
    }catch{throw new QualityError('STORAGE_FAILED','quality stage coverage','storage');}
  }
}
