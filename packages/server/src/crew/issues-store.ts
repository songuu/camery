import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {Name,createIssue} from '@camery/agents';
import type {AgentIssue} from '@camery/agents';
import {digest,freeze} from '@camery/methods';
import {CrewTaskReadMetadataSchema,CREW_TASK_READ_METADATA_SQL} from './task-metadata.js';
import {CrewError} from './contracts.js';

const Address=z.strictObject({tenantId:Name,projectId:Name,taskId:Name,expectedTreeId:Name});
const Selection=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('page'),limit:z.number().int().min(1).max(50),afterIssueId:Name.optional(),severity:z.enum(['minor','major','critical']).optional(),evidenceScope:z.enum(['text','media']).optional()}),
  z.strictObject({kind:z.literal('value'),issueId:Name}),
]);
export type CrewIssueReadSelection=z.infer<typeof Selection>;
export interface CrewIssueReadResult{catalog:{task:z.infer<typeof CrewTaskReadMetadataSchema>;issueCount:string;lastEventId:string;eventCount:string};total:string;items:Array<{issue:AgentIssue;digest:string}>;hasMore:boolean}
type IssueRow={issue_id:string;record:AgentIssue;record_digest:string};
function integer(value:unknown):string{if(typeof value!=='string'||value.length>128||!/^(0|[1-9][0-9]*)$(?![\s\S])/.test(value))throw new CrewError('STORAGE_FAILED');return BigInt(value).toString();}

/** Read immutable original issues in one repeatable read-only task snapshot. No registry, project lock or review mutation. */
export class PostgresCrewIssueReadStore{
  constructor(private readonly pool:Pool){}
  async read(scope:{tenantId:string;projectId:string},address:{taskId:string;expectedTreeId:string},selection?:CrewIssueReadSelection):Promise<CrewIssueReadResult>{
    const parsed=Address.safeParse({...scope,...address}),selected=selection===undefined?null:Selection.safeParse(selection);
    if(!parsed.success||selected&&!selected.success)throw new CrewError('INVALID_INPUT');const key=parsed.data,query=selected?.success?selected.data:null;
    let client:PoolClient;try{client=await this.pool.connect();}catch{throw new CrewError('STORAGE_FAILED');}
    try{
      await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const tasks=await client.query<{task_metadata:unknown}>(`SELECT ${CREW_TASK_READ_METADATA_SQL} AS task_metadata FROM camery_agents.agent_tasks t WHERE t.tenant_id=$1 AND t.project_id=$2 AND t.task_id=$3`,[key.tenantId,key.projectId,key.taskId]);
      if(!tasks.rows[0])throw new CrewError('NOT_FOUND');const task=CrewTaskReadMetadataSchema.parse(tasks.rows[0].task_metadata);
      if(task.tenantId!==key.tenantId||task.projectId!==key.projectId||task.taskId!==key.taskId)throw new CrewError('STORAGE_FAILED');if(task.treeId!==key.expectedTreeId)throw new CrewError('CONFLICT');
      const parameters=[key.tenantId,key.projectId,key.taskId];
      const aggregate=await client.query<{issue_count:string;last_event_id:string;event_count:string}>(`SELECT
        (SELECT pg_catalog.count(*)::text FROM camery_agents.agent_issues WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3) AS issue_count,
        COALESCE((SELECT pg_catalog.max(event_id)::text FROM camery_agents.agent_events WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3 AND action='issue_opened'),'0') AS last_event_id,
        (SELECT pg_catalog.count(*)::text FROM camery_agents.agent_events WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3 AND action='issue_opened') AS event_count`,parameters);
      const raw=aggregate.rows[0];if(!raw)throw new CrewError('STORAGE_FAILED');const catalog={task,issueCount:integer(raw.issue_count),lastEventId:integer(raw.last_event_id),eventCount:integer(raw.event_count)};
      let rows:IssueRow[]=[],total=catalog.issueCount,hasMore=false;
      if(query?.kind==='page'){
        const filtered=[...parameters,query.severity??null,query.evidenceScope??null];
        const count=await client.query<{total:string}>("SELECT pg_catalog.count(*)::text AS total FROM camery_agents.agent_issues WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3 AND ($4::text IS NULL OR record->>'severity'=$4) AND ($5::text IS NULL OR record->>'evidenceScope'=$5)",filtered);total=integer(count.rows[0]?.total);
        const result=await client.query<IssueRow>(`SELECT issue_id,record,record_digest FROM camery_agents.agent_issues WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3 AND ($4::text IS NULL OR record->>'severity'=$4) AND ($5::text IS NULL OR record->>'evidenceScope'=$5) AND ($6::text IS NULL OR issue_id COLLATE "C">$6 COLLATE "C") ORDER BY issue_id COLLATE "C" LIMIT $7`,[...filtered,query.afterIssueId??null,query.limit+1]);rows=result.rows.slice(0,query.limit);hasMore=result.rows.length>rows.length;
      }else if(query?.kind==='value'){
        const result=await client.query<IssueRow>('SELECT issue_id,record,record_digest FROM camery_agents.agent_issues WHERE tenant_id=$1 AND project_id=$2 AND task_id=$3 AND issue_id=$4',[...parameters,query.issueId]);rows=result.rows;total=rows.length.toString();
      }
      const items=rows.map(row=>{const issue=createIssue(row.record);if(issue.issueId!==row.issue_id||issue.taskId!==key.taskId||issue.scope.tenantId!==key.tenantId||issue.scope.projectId!==key.projectId||!task.objectIds.includes(issue.objectId)||digest(issue)!==row.record_digest)throw new CrewError('STORAGE_FAILED');return {issue,digest:row.record_digest};});
      await client.query('COMMIT');return freeze({catalog,total,items,hasMore});
    }catch(error){try{await client.query('ROLLBACK');}catch{throw new CrewError('STORAGE_FAILED');}if(error instanceof CrewError)throw error;throw new CrewError('STORAGE_FAILED');}
    finally{client.release();}
  }
}
