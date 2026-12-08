CREATE TABLE camery_trends.review_reports (
  tenant_id text NOT NULL, project_id text NOT NULL, task_id text NOT NULL, subject_id text NOT NULL,
  report_id text NOT NULL, operation_key text NOT NULL,
  request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  report_digest text NOT NULL CHECK (report_digest ~ '^[a-f0-9]{64}$'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL, created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,project_id,task_id,subject_id,report_id),
  UNIQUE (tenant_id,project_id,task_id,subject_id,operation_key)
);
