-- Tie a result to the exact original run and task; no native adoption or review columns are inferred.
ALTER TABLE camery_appearance.recognition_runs ADD CONSTRAINT recognition_runs_result_origin UNIQUE(tenant_id,project_key,run_id,run_digest,task_id);
CREATE TABLE camery_appearance.recognition_results (
  tenant_id text NOT NULL,
  project_key text NOT NULL,
  run_id text NOT NULL,
  run_digest text NOT NULL CHECK(length(run_digest)=64 AND run_digest ~ '^[a-f0-9]{64}$'),
  task_id text NOT NULL,
  source_digest text NOT NULL CHECK(length(source_digest)=64 AND source_digest ~ '^[a-f0-9]{64}$'),
  generated_digest text NOT NULL CHECK(length(generated_digest)=64 AND generated_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object' AND octet_length(record::text)<=8388608),
  PRIMARY KEY(tenant_id,project_key,run_id),
  FOREIGN KEY(tenant_id,project_key,run_id,run_digest,task_id) REFERENCES camery_appearance.recognition_runs(tenant_id,project_key,run_id,run_digest,task_id)
);
