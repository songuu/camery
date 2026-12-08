CREATE TABLE camery_integrations.output_manifests (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, generation_id text NOT NULL,
  record jsonb, record_digest text, fence bigint NOT NULL CHECK(fence>0), owner_id text, lease_until timestamptz,
  complete boolean NOT NULL DEFAULT false, retry_at timestamptz NOT NULL DEFAULT clock_timestamp(), error_code text,
  PRIMARY KEY(tenant_id,project_id,generation_id),
  FOREIGN KEY(tenant_id,project_id,generation_id) REFERENCES camery_integrations.generation_jobs(tenant_id,project_id,generation_id),
  CHECK((owner_id IS NULL)=(lease_until IS NULL)), CHECK((record IS NULL)=(record_digest IS NULL)),
  CHECK(record IS NULL OR jsonb_typeof(record)='object'), CHECK(NOT complete OR record IS NOT NULL)
);
CREATE TABLE camery_integrations.candidate_archives (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, generation_id text NOT NULL,
  candidate_id text NOT NULL, ordinal integer NOT NULL CHECK(ordinal BETWEEN 0 AND 7),
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  media_sha256 text NOT NULL, media_bytes integer NOT NULL CHECK(media_bytes BETWEEN 1 AND 67108864), media bytea NOT NULL,
  PRIMARY KEY(tenant_id,project_id,candidate_id), UNIQUE(tenant_id,project_id,generation_id,ordinal),
  FOREIGN KEY(tenant_id,project_id,generation_id) REFERENCES camery_integrations.output_manifests(tenant_id,project_id,generation_id),
  CHECK(octet_length(media)=media_bytes)
);
CREATE TABLE camery_integrations.generation_choices (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, context_digest text NOT NULL,
  revision bigint NOT NULL CHECK(revision>0), candidate_id text NOT NULL, record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY(tenant_id,project_id,subject_id,context_digest),
  FOREIGN KEY(tenant_id,project_id,candidate_id) REFERENCES camery_integrations.candidate_archives(tenant_id,project_id,candidate_id)
);
CREATE TABLE camery_integrations.generation_choice_receipts (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, request_key text NOT NULL,
  command_digest text NOT NULL, record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY(tenant_id,project_id,subject_id,request_key)
);
