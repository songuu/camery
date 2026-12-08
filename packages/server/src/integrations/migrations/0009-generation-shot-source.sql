-- Frozen preparations can contain large compiled prompts; filter source identities before reading their bodies.
CREATE INDEX generation_preparations_shot_source
  ON camery_integrations.preparations (
    tenant_id, project_id, subject_id,
    (record #>> '{input,source,target,tenantId}'),
    (record #>> '{input,source,target,projectId}'),
    (record #>> '{input,source,command,query,shot,id}'),
    preparation_id
  );
