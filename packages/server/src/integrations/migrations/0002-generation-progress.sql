CREATE TABLE camery_integrations.operation_progress (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, operation_id text NOT NULL,
  revision bigint NOT NULL CHECK(revision>0), sending_owner text NOT NULL, sending_fence integer NOT NULL CHECK(sending_fence>0),
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY(tenant_id,project_id,operation_id),
  FOREIGN KEY(tenant_id,project_id,operation_id) REFERENCES camery_integrations.external_operations(tenant_id,project_id,operation_id)
);
CREATE TABLE camery_integrations.operation_events (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, operation_id text NOT NULL,
  event_key text NOT NULL, command_digest text NOT NULL,
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY(tenant_id,project_id,operation_id,event_key),
  FOREIGN KEY(tenant_id,project_id,operation_id) REFERENCES camery_integrations.operation_progress(tenant_id,project_id,operation_id)
);
