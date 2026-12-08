CREATE TABLE camery_integrations.preparations (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL,
  preparation_id text NOT NULL, prepare_key text NOT NULL, command_digest text NOT NULL,
  request_digest text NOT NULL, record jsonb NOT NULL CHECK (jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY (tenant_id,project_id,preparation_id),
  UNIQUE (tenant_id,project_id,subject_id,prepare_key)
);
CREATE TABLE camery_integrations.generation_jobs (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL,
  generation_id text NOT NULL, preparation_id text NOT NULL, operation_id text NOT NULL,
  planned_task_id text NOT NULL, bound_task_id text, record jsonb NOT NULL CHECK (jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY (tenant_id,project_id,generation_id),
  UNIQUE (tenant_id,project_id,preparation_id), UNIQUE (tenant_id,project_id,operation_id), UNIQUE (tenant_id,project_id,planned_task_id),
  FOREIGN KEY (tenant_id,project_id,preparation_id) REFERENCES camery_integrations.preparations(tenant_id,project_id,preparation_id),
  FOREIGN KEY (tenant_id,bound_task_id) REFERENCES camery_durable.tasks(tenant_id,task_id)
);
CREATE TABLE camery_integrations.external_operations (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL,
  operation_id text NOT NULL, generation_id text NOT NULL, connection_id text NOT NULL, provider_operation_id text NOT NULL,
  record jsonb NOT NULL CHECK (jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY (tenant_id,project_id,operation_id), UNIQUE (tenant_id,project_id,connection_id,provider_operation_id),
  FOREIGN KEY (tenant_id,project_id,generation_id) REFERENCES camery_integrations.generation_jobs(tenant_id,project_id,generation_id)
);
CREATE TABLE camery_integrations.request_receipts (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL,
  route text NOT NULL CHECK(route IN ('generations.prepare','generations.submit')), request_key text NOT NULL,
  command_digest text NOT NULL, record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY (tenant_id,project_id,subject_id,route,request_key)
);
CREATE TABLE camery_integrations.outbox (
  tenant_id text NOT NULL, project_id text NOT NULL, generation_id text NOT NULL, task_id text NOT NULL,
  input_digest text NOT NULL, available_at timestamptz NOT NULL,
  fence bigint NOT NULL DEFAULT 0 CHECK(fence>=0), owner_id text, lease_until timestamptz, delivered_at timestamptz,
  PRIMARY KEY(tenant_id,project_id,generation_id), UNIQUE(tenant_id,task_id),
  FOREIGN KEY(tenant_id,project_id,generation_id) REFERENCES camery_integrations.generation_jobs(tenant_id,project_id,generation_id),
  CHECK ((owner_id IS NULL)=(lease_until IS NULL))
);
