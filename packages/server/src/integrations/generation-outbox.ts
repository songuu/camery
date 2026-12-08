import {z} from 'zod';
import {StableId} from '@camery/ir';
import type {Pool} from 'pg';
import type {DurableStore} from '@camery/durable';
import {GenerationScopeSchema,GenerationJobSchema,GENERATION_JOB_BYTES} from '@camery/ir/integration-generation';
import {WorkbenchDraftKeySchema,WorkbenchDraftRevisionSchema} from '@camery/ir/workbench-author-types';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture,generationDigest,generationTransaction,GenerationError} from './generation-data.js';
import {readGenerationJob,generationTaskInput,type GenerationScope} from './generation-store.js';

const Claim=z.strictObject({tenant_id:WorkbenchDraftKeySchema,project_id:WorkbenchDraftKeySchema,generation_id:StableId,task_id:StableId,input_digest:z.string().regex(/^[a-f0-9]{64}$/),fence:WorkbenchDraftRevisionSchema});
type Claim=z.infer<typeof Claim>;
/** One bounded relay. Retrying enqueue uses the original durable identity/input; acknowledgement is fenced independently. */
export class GenerationOutboxRelay{
  private readonly owner:string;private readonly leaseMs:number;
  constructor(private readonly pool:Pool,private readonly durable:Pick<DurableStore,'enqueue'>,owner:string,leaseMs:number){this.owner=generationCapture(WorkbenchDraftKeySchema,owner,256);this.leaseMs=generationCapture(z.int().min(1000).max(60000),leaseMs,64);}
  async relayOnce(input:GenerationScope):Promise<boolean>{
    const scope=generationCapture(GenerationScopeSchema,input,4096),lock='camery_integrations:relay:'+generationDigest(scope,4096);
    const claim=await generationTransaction(this.pool,lock,async client=>{
      const row=await client.query<Claim>(`WITH candidate AS (SELECT o.tenant_id,o.project_id,o.generation_id FROM camery_integrations.outbox o JOIN camery_integrations.generation_jobs j ON j.tenant_id=o.tenant_id AND j.project_id=o.project_id AND j.generation_id=o.generation_id WHERE o.tenant_id=$1 AND o.project_id=$2 AND j.subject_id=$3 AND o.delivered_at IS NULL AND o.available_at<=clock_timestamp() AND (o.lease_until IS NULL OR o.lease_until<=clock_timestamp()) AND o.fence<9223372036854775807 ORDER BY o.available_at,o.generation_id FOR UPDATE OF o SKIP LOCKED LIMIT 1) UPDATE camery_integrations.outbox o SET owner_id=$4,lease_until=clock_timestamp()+($5::integer*interval '1 millisecond'),fence=o.fence+1 FROM candidate c WHERE o.tenant_id=c.tenant_id AND o.project_id=c.project_id AND o.generation_id=c.generation_id RETURNING o.tenant_id,o.project_id,o.generation_id,o.task_id,o.input_digest,o.fence::text`,[scope.tenantId,scope.projectId,scope.authorId,this.owner,this.leaseMs]);
      if(row.rows.length>1)throw new GenerationError('STORAGE_FAILED','outbox claim cardinality');return row.rows[0]?generationCapture(Claim,row.rows[0],4096):null;
    });if(!claim)return false;
    const job=await readGenerationJob(this.pool,scope,claim.generation_id);if(!job||job.plannedTaskId!==claim.task_id||generationDigest(generationTaskInput(job),8192)!==claim.input_digest)throw new GenerationError('STORAGE_FAILED','outbox original generation input');
    const task=await this.durable.enqueue({tenantId:scope.tenantId,taskId:job.plannedTaskId,workflow:job.workflow.name,version:job.workflow.version,maxAttempts:job.workflow.maxAttempts,availableAt:new Date(job.availableAt),input:generationTaskInput(job)});
    if(task.tenantId!==scope.tenantId||task.taskId!==job.plannedTaskId||task.workflow!==job.workflow.name||task.version!==job.workflow.version||task.maxAttempts!==job.workflow.maxAttempts||!jsonEqual(task.input,generationTaskInput(job)))throw new GenerationError('CONFLICT','durable original identity differs from generation outbox');
    await generationTransaction(this.pool,lock,async client=>{
      const held=await client.query(`SELECT generation_id FROM camery_integrations.outbox WHERE tenant_id=$1 AND project_id=$2 AND generation_id=$3 AND owner_id=$4 AND fence=$5::bigint AND lease_until>clock_timestamp() AND delivered_at IS NULL FOR UPDATE`,[scope.tenantId,scope.projectId,job.generationId,this.owner,claim.fence]);if(held.rows.length!==1)throw new GenerationError('FENCE_LOST','outbox acknowledgement lease expired');
      await client.query('SELECT generation_id FROM camery_integrations.generation_jobs WHERE tenant_id=$1 AND project_id=$2 AND generation_id=$3 FOR UPDATE',[scope.tenantId,scope.projectId,job.generationId]);
      const current=await readGenerationJob(client,scope,job.generationId);if(!current||current.plannedTaskId!==job.plannedTaskId||current.boundTaskId!==null&&current.boundTaskId!==task.taskId)throw new GenerationError('CONFLICT','generation task binding changed');const next=generationCapture(GenerationJobSchema,{...current,boundTaskId:task.taskId},GENERATION_JOB_BYTES);
      const updated=await client.query('UPDATE camery_integrations.generation_jobs SET bound_task_id=$4,record=$5::jsonb,record_digest=$6 WHERE tenant_id=$1 AND project_id=$2 AND generation_id=$3 RETURNING generation_id',[scope.tenantId,scope.projectId,job.generationId,task.taskId,JSON.stringify(next),generationDigest(next,GENERATION_JOB_BYTES)]);if(updated.rows.length!==1)throw new GenerationError('STORAGE_FAILED','generation task association');
      const done=await client.query('UPDATE camery_integrations.outbox SET delivered_at=clock_timestamp(),owner_id=NULL,lease_until=NULL WHERE tenant_id=$1 AND project_id=$2 AND generation_id=$3 AND owner_id=$4 AND fence=$5::bigint RETURNING generation_id',[scope.tenantId,scope.projectId,job.generationId,this.owner,claim.fence]);if(done.rows.length!==1)throw new GenerationError('FENCE_LOST','outbox acknowledgement fence');
    });return true;
  }
}
