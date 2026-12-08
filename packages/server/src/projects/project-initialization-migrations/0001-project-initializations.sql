-- Trusted installation only. No normal runtime role receives these write privileges.
CREATE TABLE camery_projects.project_initializations (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  initialization_id text NOT NULL CHECK (initialization_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  subject_id text NOT NULL CHECK (subject_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record)='object'),
  PRIMARY KEY (tenant_id,project_id),
  FOREIGN KEY (tenant_id,project_id) REFERENCES camery_projects.projects(tenant_id,project_id)
);
