import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {Name,validateOutboxItem} from '@camery/agents';
import {decodeStoredAgentQuestion} from '@camery/agents/node';
import type {AgentQuestion} from '@camery/agents';
import {canonical,digest,freeze} from '@camery/methods';
import {CrewError} from './contracts.js';
import {CrewTaskReadMetadataSchema as Task,CREW_TASK_READ_METADATA_SQL} from './task-metadata.js';

const Address=z.strictObject({tenantId:Name,projectId:Name,taskId:Name,questionId:Name});
type Row=Parameters<typeof decodeStoredAgentQuestion>[0]&{question_id:string;task_metadata:unknown;outbox_record:unknown;outbox_digest:string|null};
export interface CrewStoredQuestionRecord{question:AgentQuestion;delivery:'none'|'pending'|'delivered';task:Pick<z.infer<typeof Task>,'treeId'|'agent'|'status'|'durableTaskId'>}
/** Read original question and matching notification in one snapshot without an Agent registry, project lock or relay. */
export class PostgresCrewQuestionRecordStore{
  constructor(private readonly pool:Pool){}
  async read(scope:{tenantId:string;projectId:string},taskId:string,questionId:string):Promise<CrewStoredQuestionRecord>{
    const parsed=Address.safeParse({...scope,taskId,questionId});if(!parsed.success)throw new CrewError('INVALID_INPUT');const key=parsed.data;
    let client:PoolClient;try{client=await this.pool.connect();}catch{throw new CrewError('STORAGE_FAILED');}
    try{
      await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const result=await client.query<Row>(`SELECT q.question_id,q.record,q.question_digest,q.gate_key,q.durable_task_id,q.gate_input_digest,q.outbox_id,o.delivered,o.record AS outbox_record,o.record_digest AS outbox_digest,
        ${CREW_TASK_READ_METADATA_SQL} AS task_metadata
        FROM camery_agents.agent_questions q JOIN camery_agents.agent_tasks t ON t.tenant_id=q.tenant_id AND t.project_id=q.project_id AND t.task_id=q.task_id
        LEFT JOIN camery_agents.agent_outbox o ON o.tenant_id=q.tenant_id AND o.project_id=q.project_id AND o.outbox_id=q.outbox_id
        WHERE q.tenant_id=$1 AND q.project_id=$2 AND q.task_id=$3 AND q.question_id=$4`,[key.tenantId,key.projectId,key.taskId,key.questionId]);
      const row=result.rows[0];if(!row)throw new CrewError('NOT_FOUND');const stored=decodeStoredAgentQuestion(row,key),task=Task.parse(row.task_metadata),question=stored.question;
      if(question.questionId!==key.questionId||row.question_id!==key.questionId||task.tenantId!==key.tenantId||task.projectId!==key.projectId||task.taskId!==key.taskId||question.objectIds.some(id=>!task.objectIds.includes(id))||stored.gateKey!==null&&stored.durableTaskId!==task.durableTaskId)throw new CrewError('STORAGE_FAILED');
      if(row.outbox_id!==null){
        const outbox=validateOutboxItem(row.outbox_record,scope),expectedId=`answer_${digest({key:{tenantId:key.tenantId,projectId:key.projectId,taskId:key.taskId},questionId:key.questionId,expected:question.questionDigest})}`;
        if(!question.answer||outbox.kind!=='signal'||outbox.outboxId!==row.outbox_id||outbox.outboxId!==expectedId||outbox.digest!==row.outbox_digest||typeof row.delivered!=='boolean'||outbox.gateInputDigest!==stored.gateInputDigest||outbox.payload.taskId!==stored.durableTaskId||outbox.payload.gateKey!==stored.gateKey||outbox.payload.signalId!==expectedId||outbox.payload.actorId!==question.answer.actorId||canonical(outbox.payload.value)!==canonical({questionDigest:question.questionDigest,answer:question.answer.value}))throw new CrewError('STORAGE_FAILED');
      }else if(question.status==='answered'&&stored.gateKey!==null)throw new CrewError('STORAGE_FAILED');
      const value:CrewStoredQuestionRecord={question,delivery:stored.delivery,task:{treeId:task.treeId,agent:task.agent,status:task.status,durableTaskId:task.durableTaskId}};
      await client.query('COMMIT');return freeze(value);
    }catch(error){try{await client.query('ROLLBACK');}catch{throw new CrewError('STORAGE_FAILED');}if(error instanceof CrewError)throw error;throw new CrewError('STORAGE_FAILED');}
    finally{client.release();}
  }
}
