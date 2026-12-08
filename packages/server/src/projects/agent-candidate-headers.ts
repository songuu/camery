import {z} from 'zod';
import type {Pool} from 'pg';
import {StableId} from '@camery/ir';
import {WorkbenchAgentHeaderSchema} from '@camery/ir/workbench-agent-provenance';
import {snapshotJson} from '@camery/methods/json';
import {freeze} from '@camery/methods';
import {ProjectIdentityScopeSchema} from './contracts.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand} from './project-command-data.js';

const Id=StableId.refine(value=>value.length===26);
const Query=z.strictObject({scope:ProjectIdentityScopeSchema,target:z.strictObject({tenantId:Id,projectId:Id}),candidateIds:z.array(Id).max(200)}).refine(value=>new Set(value.candidateIds).size===value.candidateIds.length);
export type AgentCandidateHeadersQuery=z.infer<typeof Query>;
/** Immutable hints only: one bounded scalar read through the original intent-reader pool, never the catalog's separate view-only role. */
export async function readAgentCandidateHeaders(pool:Pick<Pool,'query'>,input:AgentCandidateHeadersQuery){
  const query=captureProjectCommand(Query,input,'agent candidate header query',16384);if(!query.candidateIds.length)return [];
  try{
    const result=await pool.query(`SELECT ci.change_id AS "candidateId",ci.ir_actor_id AS "authorId",ci.actor_key AS "authorKey",ci.actor_kind AS "authorKind",ci.record#>'{source,workbenchAgent}' AS "workbenchAgent"
      FROM camery_projects.candidate_intents ci
      WHERE ci.tenant_id=$1 AND ci.project_id=$2 AND ci.ir_tenant_id=$3 AND ci.ir_project_id=$4
        AND ci.change_id=ANY($5::text[]) AND ci.record#>>'{source,kind}'='manual' AND ci.record#>'{source,workbenchAgent}' IS NOT NULL
      ORDER BY ci.change_id COLLATE "C" DESC`,[query.scope.tenantId,query.scope.projectId,query.target.tenantId,query.target.projectId,query.candidateIds]);
    const headers=z.array(WorkbenchAgentHeaderSchema).max(200).parse(snapshotJson(result.rows,524288,65536));
    if(headers.length>query.candidateIds.length||new Set(headers.map(row=>row.candidateId)).size!==headers.length||headers.some(row=>!query.candidateIds.includes(row.candidateId)))throw new Error();
    return freeze(headers);
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','bounded immutable agent candidate headers');}
}
