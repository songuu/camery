import type {Pool} from 'pg';
import type {AgentRegistry} from '@camery/agents';
import {Pin} from '@camery/methods';
import {z} from 'zod';
import {CrewSummarySchema,CrewTaskPageSchema,CrewTaskSchema,CrewQuestionSchema,CrewQuestionPageSchema} from '@camery/ir/crew';
import type {CrewTaskQuery,CrewQuestionQuery,CrewQuestion} from '@camery/ir/crew';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';
import {CrewError} from './contracts.js';
import type {CrewScope,CrewReadStore} from './contracts.js';

const taskPosition=z.strictObject({taskId:z.string().min(1).max(200)}),questionPosition=taskPosition.extend({questionId:z.string().min(1).max(200)});
const taskFields=`t.task_id AS "taskId",t.tree_id AS "treeId",t.record->>'parentId' AS "parentId",
  pg_catalog.jsonb_build_object('id',t.record#>>'{agent,id}','version',t.record#>>'{agent,version}') AS agent,
  t.record->>'status' AS status,t.revision,t.record#>'{scope,objectIds}' AS "objectIds",t.record->'dependencies' AS dependencies,
  ARRAY(SELECT d.value FROM pg_catalog.jsonb_array_elements_text(t.record->'dependencies') d(value)
    LEFT JOIN camery_agents.agent_tasks dependency ON dependency.tenant_id=t.tenant_id AND dependency.project_id=t.project_id AND dependency.task_id=d.value
    WHERE dependency.record->>'status' IS DISTINCT FROM 'succeeded' ORDER BY d.value COLLATE "C") AS "blockedBy",
  (SELECT pg_catalog.count(*) FROM camery_agents.agent_questions q WHERE q.tenant_id=t.tenant_id AND q.project_id=t.project_id AND q.task_id=t.task_id AND q.record->>'status'='open') AS "openQuestions",
  (SELECT pg_catalog.count(*) FROM camery_agents.agent_issues i WHERE i.tenant_id=t.tenant_id AND i.project_id=t.project_id AND i.task_id=t.task_id) AS "issueCount",t.record->>'errorCode' AS "errorCode"`;
const questionFields=`q.task_id AS "taskId",t.tree_id AS "treeId",q.question_id AS "questionId",t.record#>>'{agent,id}' AS "agentId",
  (SELECT pg_catalog.jsonb_agg(member.record->'agent') FROM camery_agents.agent_tasks member WHERE member.tenant_id=t.tenant_id AND member.project_id=t.project_id AND member.tree_id=t.tree_id) AS "agentPins",
  q.record->>'prompt' AS prompt,q.record->'choices' AS choices,q.record->'objectIds' AS "objectIds",q.question_digest AS "questionDigest",q.record->>'status' AS status,
  CASE WHEN q.record->>'status'='answered' THEN pg_catalog.jsonb_build_object('actorId',q.record#>>'{answer,actorId}',
    'excerpt',pg_catalog.left(CASE WHEN pg_catalog.jsonb_typeof(q.record#>'{answer,value}')='string' THEN q.record#>>'{answer,value}' ELSE (q.record#>'{answer,value}')::text END,1000),
    'truncated',pg_catalog.length(CASE WHEN pg_catalog.jsonb_typeof(q.record#>'{answer,value}')='string' THEN q.record#>>'{answer,value}' ELSE (q.record#>'{answer,value}')::text END)>1000) ELSE NULL END AS answer,
  CASE WHEN q.outbox_id IS NULL THEN 'none' WHEN o.delivered THEN 'delivered' ELSE 'pending' END AS delivery`;
const questionFrom=`FROM camery_agents.agent_questions q JOIN camery_agents.agent_tasks t ON t.tenant_id=q.tenant_id AND t.project_id=q.project_id AND t.task_id=q.task_id
  LEFT JOIN camery_agents.agent_outbox o ON o.tenant_id=q.tenant_id AND o.project_id=q.project_id AND o.outbox_id=q.outbox_id`;
function capture<S extends z.ZodType>(schema:S,value:unknown):z.infer<S>{try{return captureProjectCommand(schema,value,'crew response',983040);}catch{throw new CrewError('STORAGE_FAILED');}}
function numeric(row:Record<string,unknown>,fields:readonly string[]){return {...row,...Object.fromEntries(fields.map(field=>[field,Number(row[field])]))};}
function cursor<S extends z.ZodType>(binding:unknown,token:string,schema:S):z.infer<S>{try{return decodeReadCursor(binding,token,schema);}catch{throw new CrewError('INVALID_INPUT');}}
/** Live keyset pages. Reads project existing records; never dispatches, synchronizes tasks or creates projects. */
export class PostgresCrewReadStore implements CrewReadStore{
  constructor(private readonly pool:Pool,private readonly agents:AgentRegistry){}
  private projectQuestion(input:unknown):CrewQuestion{
    const raw=z.object({agentPins:z.array(Pin).min(1).max(1000)}).passthrough().parse(input),{agentPins,...record}=raw;let answerable=false;
    try{for(const pin of agentPins)this.agents.resolve(pin);answerable=true;}catch{/* Answering loads the complete task tree; all of its pinned agent definitions must be available. */}
    return capture(CrewQuestionSchema,{...record,answerable});
  }
  async summary(scope:CrewScope){
    const result=await this.pool.query<{tasks:unknown;questions:unknown;issues:string}>(`WITH tasks AS (SELECT record->>'status' status FROM camery_agents.agent_tasks WHERE tenant_id=$1 AND project_id=$2),
      questions AS (SELECT record->>'status' status FROM camery_agents.agent_questions WHERE tenant_id=$1 AND project_id=$2)
      SELECT (SELECT pg_catalog.jsonb_build_object('total',pg_catalog.count(*),'queued',pg_catalog.count(*) FILTER(WHERE status='queued'),'running',pg_catalog.count(*) FILTER(WHERE status='running'),'waiting',pg_catalog.count(*) FILTER(WHERE status='waiting'),'succeeded',pg_catalog.count(*) FILTER(WHERE status='succeeded'),'failed',pg_catalog.count(*) FILTER(WHERE status='failed'),'cancelled',pg_catalog.count(*) FILTER(WHERE status='cancelled')) FROM tasks) tasks,
      (SELECT pg_catalog.jsonb_build_object('open',pg_catalog.count(*) FILTER(WHERE status='open'),'answered',pg_catalog.count(*) FILTER(WHERE status='answered')) FROM questions) questions,
      (SELECT pg_catalog.count(*) FROM camery_agents.agent_issues WHERE tenant_id=$1 AND project_id=$2) issues`,[scope.tenantId,scope.projectId]);
    const row=result.rows[0];if(!row)throw new CrewError('STORAGE_FAILED');return capture(CrewSummarySchema,{contractVersion:1,projectId:scope.projectId,...row,issues:Number(row.issues)});
  }
  async tasks(scope:CrewScope,query:CrewTaskQuery){
    const binding={kind:'crew-tasks',...scope,status:query.status??null,agentId:query.agentId??null,...(query.taskId===undefined?{}:{taskId:query.taskId})},position=query.cursor?cursor(binding,query.cursor,taskPosition):null,limit=query.limit??20;
    const result=await this.pool.query<{total:string;items:Record<string,unknown>[]}>(`WITH filtered AS (SELECT ${taskFields} FROM camery_agents.agent_tasks t WHERE t.tenant_id=$1 AND t.project_id=$2 AND ($3::text IS NULL OR t.record->>'status'=$3) AND ($4::text IS NULL OR t.record#>>'{agent,id}'=$4) AND ($7::text IS NULL OR t.task_id=$7)),page AS (SELECT * FROM filtered WHERE $5::text IS NULL OR "taskId" COLLATE "C">$5 COLLATE "C" ORDER BY "taskId" COLLATE "C" LIMIT $6)
      SELECT (SELECT pg_catalog.count(*) FROM filtered) total,COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page) ORDER BY "taskId" COLLATE "C") FROM page),'[]'::jsonb) items`,[scope.tenantId,scope.projectId,query.status??null,query.agentId??null,position?.taskId??null,limit+1,query.taskId??null]);
    const row=result.rows[0];if(!row)throw new CrewError('STORAGE_FAILED');const items=row.items.slice(0,limit).map(item=>capture(CrewTaskSchema,numeric(item,['revision','openQuestions','issueCount'])));
    return fitSharedRows(CrewTaskPageSchema,items,selected=>{const last=selected.at(-1);return {contractVersion:1,projectId:scope.projectId,total:Number(row.total),items:selected,nextCursor:row.items.length>selected.length&&last?encodeReadCursor(binding,{taskId:last.taskId}):null};});
  }
  async questions(scope:CrewScope,query:CrewQuestionQuery){
    const binding={kind:'crew-questions',...scope,status:query.status??null,taskId:query.taskId??null},position=query.cursor?cursor(binding,query.cursor,questionPosition):null,limit=query.limit??20;
    const result=await this.pool.query<{total:string;items:unknown[]}>(`WITH filtered AS (SELECT ${questionFields} ${questionFrom} WHERE q.tenant_id=$1 AND q.project_id=$2 AND ($3::text IS NULL OR q.record->>'status'=$3) AND ($4::text IS NULL OR q.task_id=$4)),page AS (SELECT * FROM filtered WHERE $5::text IS NULL OR ("taskId" COLLATE "C","questionId" COLLATE "C")>($5 COLLATE "C",$6 COLLATE "C") ORDER BY "taskId" COLLATE "C","questionId" COLLATE "C" LIMIT $7)
      SELECT (SELECT pg_catalog.count(*) FROM filtered) total,COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page) ORDER BY "taskId" COLLATE "C","questionId" COLLATE "C") FROM page),'[]'::jsonb) items`,[scope.tenantId,scope.projectId,query.status??null,query.taskId??null,position?.taskId??null,position?.questionId??null,limit+1]);
    const row=result.rows[0];if(!row)throw new CrewError('STORAGE_FAILED');const items=row.items.slice(0,limit).map(item=>this.projectQuestion(item));
    return fitSharedRows(CrewQuestionPageSchema,items,selected=>{const last=selected.at(-1);return {contractVersion:1,projectId:scope.projectId,total:Number(row.total),items:selected,nextCursor:row.items.length>selected.length&&last?encodeReadCursor(binding,{taskId:last.taskId,questionId:last.questionId}):null};});
  }
  async question(scope:CrewScope,taskId:string,questionId:string):Promise<CrewQuestion>{
    const result=await this.pool.query(`SELECT ${questionFields} ${questionFrom} WHERE q.tenant_id=$1 AND q.project_id=$2 AND q.task_id=$3 AND q.question_id=$4`,[scope.tenantId,scope.projectId,taskId,questionId]);
    if(!result.rows.length)throw new CrewError('NOT_FOUND');return this.projectQuestion(result.rows[0]);
  }
}
