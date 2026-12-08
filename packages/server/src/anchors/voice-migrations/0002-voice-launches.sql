-- New launch, original durable task and project reservation are committed by one caller-owned transaction.
CREATE TABLE camery_voice_casting.launches (
  tenant_id text NOT NULL,
  project_key text NOT NULL,
  preparation_id text NOT NULL,
  launch_id text NOT NULL CHECK (length(launch_id)=26 AND launch_id ~ '^[0-7][0-9A-HJKMNP-TV-Z]{25}$'),
  subject_id text NOT NULL,
  ir_author_id text NOT NULL,
  ir_tenant_id text NOT NULL,
  ir_project_id text NOT NULL,
  command_digest text NOT NULL CHECK (length(command_digest)=64 AND command_digest ~ '^[a-f0-9]{64}$'),
  task_id text NOT NULL,
  allocation_id text NOT NULL,
  record_digest text NOT NULL CHECK (length(record_digest)=64 AND record_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  record jsonb NOT NULL CHECK (jsonb_typeof(record)='object' AND octet_length(record::text)<=262144),
  PRIMARY KEY (tenant_id,project_key,preparation_id),
  UNIQUE (tenant_id,project_key,launch_id),
  UNIQUE (tenant_id,task_id),
  FOREIGN KEY (tenant_id,project_key,preparation_id) REFERENCES camery_voice_casting.preparations(tenant_id,project_key,preparation_id),
  FOREIGN KEY (tenant_id,project_key,launch_id) REFERENCES camery_voice_casting.identities(tenant_id,project_key,identity_id),
  FOREIGN KEY (tenant_id,task_id) REFERENCES camery_durable.tasks(tenant_id,task_id),
  FOREIGN KEY (tenant_id,project_key,allocation_id) REFERENCES camery_agents.budget_allocations(tenant_id,project_id,allocation_id)
);
