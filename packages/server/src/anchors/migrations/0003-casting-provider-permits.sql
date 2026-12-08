-- Installed by the explicit casting migration only. Physical aliases and active slots are shared across worker processes.
CREATE TABLE camery_anchor_casting.provider_connections (
  tenant_id text NOT NULL,
  connection_id text NOT NULL,
  physical_digest text NOT NULL CHECK (length(physical_digest)=64 AND physical_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,connection_id),
  UNIQUE (tenant_id,physical_digest),
  UNIQUE (tenant_id,connection_id,physical_digest)
);
CREATE TABLE camery_anchor_casting.provider_permits (
  tenant_id text NOT NULL,
  connection_id text NOT NULL,
  project_key text NOT NULL,
  preparation_id text NOT NULL,
  task_id text NOT NULL,
  candidate_id text NOT NULL,
  candidate_index integer NOT NULL CHECK (candidate_index BETWEEN 0 AND 7),
  permit_id text NOT NULL,
  physical_digest text NOT NULL CHECK (length(physical_digest)=64 AND physical_digest ~ '^[a-f0-9]{64}$'),
  binding_digest text NOT NULL CHECK (length(binding_digest)=64 AND binding_digest ~ '^[a-f0-9]{64}$'),
  maximum_concurrent_jobs integer NOT NULL CHECK (maximum_concurrent_jobs BETWEEN 1 AND 64),
  binding jsonb NOT NULL CHECK (jsonb_typeof(binding)='object' AND octet_length(binding::text)<=32768),
  held_record jsonb NOT NULL CHECK (jsonb_typeof(held_record)='object' AND octet_length(held_record::text)<=8192),
  held_digest text NOT NULL CHECK (length(held_digest)=64 AND held_digest ~ '^[a-f0-9]{64}$'),
  state text NOT NULL CHECK (state IN ('held','released')),
  release_record jsonb,
  release_digest text,
  evidence jsonb,
  evidence_digest text,
  PRIMARY KEY (tenant_id,permit_id),
  UNIQUE (tenant_id,task_id,candidate_id),
  FOREIGN KEY (tenant_id,connection_id,physical_digest) REFERENCES camery_anchor_casting.provider_connections(tenant_id,connection_id,physical_digest),
  FOREIGN KEY (tenant_id,project_key,preparation_id) REFERENCES camery_anchor_casting.preparations(tenant_id,project_key,preparation_id),
  FOREIGN KEY (tenant_id,project_key,candidate_id) REFERENCES camery_anchor_casting.identities(tenant_id,project_key,identity_id),
  FOREIGN KEY (tenant_id,task_id) REFERENCES camery_durable.tasks(tenant_id,task_id),
  CHECK ((state='held' AND release_record IS NULL AND release_digest IS NULL AND evidence IS NULL AND evidence_digest IS NULL)
    OR (state='released' AND release_record IS NOT NULL AND release_digest IS NOT NULL AND evidence IS NOT NULL AND evidence_digest IS NOT NULL AND jsonb_typeof(release_record)='object' AND octet_length(release_record::text)<=32768 AND length(release_digest)=64 AND release_digest ~ '^[a-f0-9]{64}$' AND jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=32768 AND length(evidence_digest)=64 AND evidence_digest ~ '^[a-f0-9]{64}$'))
);
CREATE INDEX casting_active_provider_permits ON camery_anchor_casting.provider_permits(tenant_id,connection_id,maximum_concurrent_jobs) WHERE state='held';
