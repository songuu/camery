-- Author image review. It does not select an image, adopt a native object, or schedule a generation.
CREATE TABLE camery_integrations.candidate_reviews (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, generation_id text NOT NULL,
  candidate_id text NOT NULL, revision bigint NOT NULL CHECK(revision>0), archive_digest text NOT NULL,
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY(tenant_id,project_id,subject_id,candidate_id),
  FOREIGN KEY(tenant_id,project_id,candidate_id) REFERENCES camery_integrations.candidate_archives(tenant_id,project_id,candidate_id),
  FOREIGN KEY(tenant_id,project_id,generation_id) REFERENCES camery_integrations.generation_jobs(tenant_id,project_id,generation_id)
);
CREATE TABLE camery_integrations.candidate_review_receipts (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, request_key text NOT NULL,
  command_digest text NOT NULL, record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  PRIMARY KEY(tenant_id,project_id,subject_id,request_key)
);
