import {z} from 'zod';
import {Name} from '@camery/agents';
import {Pin} from '@camery/methods';
import {CrewTaskStatusSchema} from '@camery/ir/crew';

export const CrewTaskReadMetadataSchema=z.strictObject({tenantId:Name,projectId:Name,taskId:Name,treeId:Name,agent:Pin,status:CrewTaskStatusSchema,objectIds:z.array(Name).max(1000),durableTaskId:Name.nullable()});
// The fixed alias is internal SQL, never an identifier taken from a request. Input/output and job bodies stay private.
export const CREW_TASK_READ_METADATA_SQL="pg_catalog.jsonb_build_object('tenantId',t.record#>>'{scope,tenantId}','projectId',t.record#>>'{scope,projectId}','taskId',t.record->>'taskId','treeId',t.tree_id,'agent',t.record->'agent','status',t.record->>'status','objectIds',t.record#>'{scope,objectIds}','durableTaskId',t.durable_task_id)";
