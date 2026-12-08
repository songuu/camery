-- Only scalar headers cross this capability boundary. Source bodies stay with their original hosts.
CREATE INDEX shared_candidate_manual_native_idx ON camery_projects.candidate_intents(ir_tenant_id,ir_project_id,change_id COLLATE "C");
CREATE INDEX shared_candidate_outline_native_idx ON camery_projects.outline_candidate_intents(ir_tenant_id,ir_project_id,change_id COLLATE "C");
CREATE INDEX shared_candidate_screenplay_native_idx ON camery_projects.screenplay_candidate_intents(ir_tenant_id,ir_project_id,change_id COLLATE "C");
CREATE VIEW camery_projects.shared_candidate_projects WITH (security_barrier=true) AS
SELECT p.tenant_id,p.project_id,p.ir_tenant_id,p.ir_project_id,
  v.head_revision AS snapshot_revision,v.write_version
FROM camery_projects.projects p JOIN camery_versioning.projects v
  ON v.tenant_id=p.ir_tenant_id AND v.project_id=p.ir_project_id;

CREATE VIEW camery_projects.shared_candidate_headers WITH (security_barrier=true) AS
SELECT p.tenant_id,p.project_id,p.ir_tenant_id,p.ir_project_id,h.change_id,
  p.snapshot_revision,p.write_version,h.owner_count,h.source_kind,h.source_key,h.run_id,h.application_id,
  h.status,h.author_id,h.author_key,h.created_at,h.base_revision,h.operation_count,
  h.atomic_unit,h.scope_kind,h.scope_id,h.consistent
FROM camery_projects.shared_candidate_projects p CROSS JOIN LATERAL (
-- Correlation precedes materialized owner aggregation, so another tenant's JSON is never aggregated for this project.
WITH screenplay_intents AS (
  SELECT * FROM camery_projects.screenplay_candidate_intents c WHERE c.ir_tenant_id=p.ir_tenant_id AND c.ir_project_id=p.ir_project_id
), screenplay_bindings AS (
  SELECT * FROM camery_screenplay.native_bindings b WHERE b.formal_tenant_id=p.ir_tenant_id AND b.formal_project_id=p.ir_project_id
), claims AS (
  SELECT c.tenant_id,c.project_id,c.ir_tenant_id,c.ir_project_id,c.change_id,c.application_id,
    c.record#>>'{source,kind}' AS source_kind,c.record#>>'{source,source,runId}' AS source_key,
    c.record#>>'{source,source,runId}' AS run_id,c.ir_actor_id AS author_id,c.actor_key AS author_key,
    pg_catalog.to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
    c.record#>>'{expectation,expectedSnapshotRevision}' AS base_revision,
    COALESCE(r.record->>'status',CASE WHEN c.record->'request'='null'::pg_catalog.jsonb THEN 'unchanged' ELSE 'prepared' END) AS fallback_status,
    CASE WHEN c.record->'request'='null'::pg_catalog.jsonb THEN 0 ELSE pg_catalog.jsonb_array_length(c.record#>'{request,ops}') END AS operation_count,
    'change'::pg_catalog.text AS atomic_unit,'project'::pg_catalog.text AS scope_kind,c.ir_project_id AS scope_id,true AS consistent
  FROM camery_projects.candidate_intents c LEFT JOIN camery_projects.candidate_receipts r
    ON r.tenant_id=c.tenant_id AND r.project_id=c.project_id AND r.application_id=c.application_id AND r.intent_digest=c.digest
  WHERE c.ir_tenant_id=p.ir_tenant_id AND c.ir_project_id=p.ir_project_id
  UNION ALL
  SELECT c.tenant_id,c.project_id,c.ir_tenant_id,c.ir_project_id,c.change_id,c.application_id,
    'outline',c.run_id,c.run_id,c.ir_actor_id,c.actor_key,
    pg_catalog.to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    c.record#>>'{expectation,expectedSnapshotRevision}',
    COALESCE(r.record->>'status',CASE WHEN c.record->'request'='null'::pg_catalog.jsonb THEN 'unchanged' ELSE 'prepared' END),
    pg_catalog.jsonb_array_length(c.record#>'{draft,operations}'),'project','project',c.ir_project_id,true
  FROM camery_projects.outline_candidate_intents c LEFT JOIN camery_projects.outline_candidate_receipts r
    ON r.tenant_id=c.tenant_id AND r.project_id=c.project_id AND r.application_id=c.application_id AND r.intent_digest=c.digest
  WHERE c.ir_tenant_id=p.ir_tenant_id AND c.ir_project_id=p.ir_project_id
  UNION ALL
  SELECT COALESCE(c.tenant_id,b.tenant_id),COALESCE(c.project_id,b.project_id),
    COALESCE(c.ir_tenant_id,b.formal_tenant_id),COALESCE(c.ir_project_id,b.formal_project_id),COALESCE(c.change_id,b.change_id),c.application_id,
    'screenplay',COALESCE(c.source_candidate_id,b.candidate_id),g.run_id,
    COALESCE(c.ir_actor_id,b.record#>>'{mapping,request,author,id}'),c.actor_key,
    pg_catalog.to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    COALESCE(c.source_revision::pg_catalog.text,b.source_revision::pg_catalog.text),COALESCE(r.record->>'status','prepared'),
    pg_catalog.jsonb_array_length(b.record#>'{mapping,request,ops}'),'episode','episode',
    COALESCE(c.episode_id,b.record#>>'{mapping,request,ops,0,value,episode_id}'),
    CASE WHEN c.change_id IS NULL OR b.change_id IS NULL THEN true ELSE
      c.tenant_id=b.tenant_id AND c.project_id=b.project_id AND c.source_candidate_id=b.candidate_id
      AND c.ir_actor_id=b.record#>>'{mapping,request,author,id}' END
  FROM screenplay_intents c FULL JOIN screenplay_bindings b
    ON b.formal_tenant_id=c.ir_tenant_id AND b.formal_project_id=c.ir_project_id AND b.change_id=c.change_id
  LEFT JOIN camery_projects.screenplay_candidate_receipts r
    ON r.tenant_id=c.tenant_id AND r.project_id=c.project_id AND r.application_id=c.application_id AND r.intent_digest=c.digest
  LEFT JOIN camery_screenplay.generation_runs g
    ON g.tenant_id=COALESCE(c.tenant_id,b.tenant_id) AND g.project_id=COALESCE(c.project_id,b.project_id)
      AND g.candidate_id=COALESCE(c.source_candidate_id,b.candidate_id)
), owners AS (
  -- Count before any source/run/cursor filters. Multiple hosts can never hide each other.
  SELECT ir_tenant_id,ir_project_id,change_id,pg_catalog.count(*) AS owner_count,
    pg_catalog.min(tenant_id) AS tenant_id,pg_catalog.min(project_id) AS project_id,
    pg_catalog.min(application_id) AS application_id,pg_catalog.min(source_kind) AS source_kind,
    pg_catalog.min(source_key) AS source_key,pg_catalog.min(run_id) AS run_id,
    pg_catalog.min(author_id) AS author_id,pg_catalog.min(author_key) AS author_key,
    pg_catalog.min(created_at) AS created_at,pg_catalog.min(base_revision) AS base_revision,
    pg_catalog.min(fallback_status) AS fallback_status,pg_catalog.min(operation_count) AS operation_count,
    pg_catalog.min(atomic_unit) AS atomic_unit,pg_catalog.min(scope_kind) AS scope_kind,
    pg_catalog.min(scope_id) AS scope_id,pg_catalog.bool_and(consistent IS TRUE) AS consistent
  FROM claims GROUP BY ir_tenant_id,ir_project_id,change_id
), keys AS (
  SELECT tenant_id AS ir_tenant_id,project_id AS ir_project_id,change_id FROM camery_versioning.changes
    WHERE tenant_id=p.ir_tenant_id AND project_id=p.ir_project_id
  UNION SELECT ir_tenant_id,ir_project_id,change_id FROM owners
)
SELECT k.change_id,COALESCE(o.owner_count,0) AS owner_count,
  COALESCE(o.source_kind,'unmanaged') AS source_kind,o.source_key,o.run_id,o.application_id,
  COALESCE(v.status,o.fallback_status) AS status,
  COALESCE(o.author_id,v.record#>>'{request,author,id}') AS author_id,o.author_key,o.created_at,
  COALESCE(o.base_revision,v.record#>>'{request,base_revision}') AS base_revision,
  COALESCE(o.operation_count,pg_catalog.jsonb_array_length(v.record#>'{request,ops}')) AS operation_count,
  o.atomic_unit,o.scope_kind,o.scope_id,
  CASE WHEN o.owner_count IS NULL THEN true ELSE o.consistent
    AND o.tenant_id=p.tenant_id AND o.project_id=p.project_id END AS consistent
FROM keys k LEFT JOIN owners o ON o.ir_tenant_id=k.ir_tenant_id AND o.ir_project_id=k.ir_project_id AND o.change_id=k.change_id
LEFT JOIN camery_versioning.changes v ON v.tenant_id=k.ir_tenant_id AND v.project_id=k.ir_project_id AND v.change_id=k.change_id
) h;
