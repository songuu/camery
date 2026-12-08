CREATE TABLE camery_integrations.generation_cancellations (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, generation_id text NOT NULL,
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY(tenant_id,project_id,generation_id),
  FOREIGN KEY(tenant_id,project_id,generation_id) REFERENCES camery_integrations.generation_jobs(tenant_id,project_id,generation_id)
);
CREATE TABLE camery_integrations.generation_cancel_receipts (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, request_key text NOT NULL,
  generation_id text NOT NULL, command_digest text NOT NULL,
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY(tenant_id,project_id,subject_id,request_key),
  FOREIGN KEY(tenant_id,project_id,generation_id) REFERENCES camery_integrations.generation_cancellations(tenant_id,project_id,generation_id)
);
