-- Human decisions bind one actual immutable generated result; no generation or native adoption is inferred.
ALTER TABLE camery_appearance.recognition_results ADD CONSTRAINT recognition_results_review_origin UNIQUE(tenant_id,project_key,run_id,run_digest,generated_digest);
CREATE TABLE camery_appearance.recognition_reviews (
  tenant_id text NOT NULL,
  project_key text NOT NULL,
  run_id text NOT NULL,
  run_digest text NOT NULL CHECK(length(run_digest)=64 AND run_digest ~ '^[a-f0-9]{64}$'),
  generated_digest text NOT NULL CHECK(length(generated_digest)=64 AND generated_digest ~ '^[a-f0-9]{64}$'),
  review_id text NOT NULL CHECK(length(review_id)=26),
  subject_id text NOT NULL,
  ir_author_id text NOT NULL,
  ir_tenant_id text NOT NULL,
  ir_project_id text NOT NULL,
  source_digest text NOT NULL CHECK(length(source_digest)=64 AND source_digest ~ '^[a-f0-9]{64}$'),
  command_digest text NOT NULL CHECK(length(command_digest)=64 AND command_digest ~ '^[a-f0-9]{64}$'),
  review_digest text NOT NULL CHECK(length(review_digest)=64 AND review_digest ~ '^[a-f0-9]{64}$'),
  record_digest text NOT NULL CHECK(length(record_digest)=64 AND record_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object' AND octet_length(record::text)<=4194304),
  PRIMARY KEY(tenant_id,project_key,review_id),
  FOREIGN KEY(tenant_id,project_key,run_id,run_digest,generated_digest) REFERENCES camery_appearance.recognition_results(tenant_id,project_key,run_id,run_digest,generated_digest)
);
