-- Explicit installer source only. Preparation is separate from task, budget and audio success.
CREATE TABLE camery_voice_casting.preparations (
  tenant_id text NOT NULL,
  project_key text NOT NULL,
  preparation_id text NOT NULL CHECK (length(preparation_id)=26 AND preparation_id ~ '^[0-7][0-9A-HJKMNP-TV-Z]{25}$'),
  subject_id text NOT NULL,
  principal_kind text NOT NULL CHECK (principal_kind='user'),
  ir_author_id text NOT NULL CHECK (length(ir_author_id)=26 AND ir_author_id ~ '^[0-7][0-9A-HJKMNP-TV-Z]{25}$'),
  ir_tenant_id text NOT NULL,
  ir_project_id text NOT NULL,
  command_digest text NOT NULL CHECK (length(command_digest)=64 AND command_digest ~ '^[a-f0-9]{64}$'),
  record_digest text NOT NULL CHECK (length(record_digest)=64 AND record_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  record jsonb NOT NULL CHECK (jsonb_typeof(record)='object' AND octet_length(record::text)<=33554432),
  PRIMARY KEY (tenant_id,project_key,preparation_id),
  FOREIGN KEY (tenant_id,project_key) REFERENCES camery_projects.projects(tenant_id,project_id),
  FOREIGN KEY (tenant_id,principal_kind,subject_id) REFERENCES camery_projects.principals(tenant_id,principal_kind,principal_key),
  FOREIGN KEY (ir_tenant_id,ir_project_id) REFERENCES camery_versioning.projects(tenant_id,project_id)
);
CREATE INDEX voice_preparations_owner_idx ON camery_voice_casting.preparations(tenant_id,project_key,subject_id,preparation_id);
CREATE TABLE camery_voice_casting.identities (
  tenant_id text NOT NULL,
  project_key text NOT NULL,
  identity_id text NOT NULL CHECK (length(identity_id)=26 AND identity_id ~ '^[0-7][0-9A-HJKMNP-TV-Z]{25}$'),
  preparation_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('preparation','candidate','launch')),
  candidate_index integer,
  PRIMARY KEY (tenant_id,project_key,identity_id),
  UNIQUE (tenant_id,project_key,preparation_id,candidate_index),
  CHECK ((role='preparation' AND identity_id=preparation_id AND candidate_index IS NULL) OR (role='candidate' AND identity_id<>preparation_id AND candidate_index IS NOT NULL AND candidate_index BETWEEN 0 AND 7) OR (role='launch' AND identity_id<>preparation_id AND candidate_index IS NULL)),
  FOREIGN KEY (tenant_id,project_key,preparation_id) REFERENCES camery_voice_casting.preparations(tenant_id,project_key,preparation_id)
);
