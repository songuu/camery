-- The common physical namespace is also used by image/voice casting. Slots never expire on worker loss.
CREATE TABLE camery_integrations.provider_permits (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, generation_id text NOT NULL,
  task_id text NOT NULL, operation_id text NOT NULL, connection_id text NOT NULL, physical_digest text NOT NULL,
  binding_digest text NOT NULL, maximum_concurrent_jobs integer NOT NULL CHECK(maximum_concurrent_jobs BETWEEN 1 AND 64),
  state text NOT NULL CHECK(state IN ('held','released')), release_digest text,
  PRIMARY KEY(tenant_id,task_id),
  UNIQUE(tenant_id,project_id,generation_id),
  FOREIGN KEY(tenant_id,project_id,generation_id) REFERENCES camery_integrations.generation_jobs(tenant_id,project_id,generation_id),
  FOREIGN KEY(tenant_id,task_id) REFERENCES camery_durable.tasks(tenant_id,task_id),
  FOREIGN KEY(tenant_id,connection_id,physical_digest) REFERENCES camery_anchor_casting.provider_connections(tenant_id,connection_id,physical_digest),
  CHECK((state='held' AND release_digest IS NULL) OR (state='released' AND release_digest IS NOT NULL))
);
CREATE INDEX generation_active_provider_permits ON camery_integrations.provider_permits(tenant_id,connection_id,maximum_concurrent_jobs) WHERE state='held';
