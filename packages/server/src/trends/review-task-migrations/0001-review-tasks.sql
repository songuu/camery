CREATE TABLE camery_trends.review_tasks (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  subject_id text NOT NULL,
  task_id text COLLATE "C" NOT NULL,
  entry_digest text NOT NULL CHECK (entry_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record)='object' AND octet_length(record::text)<=524288),
  PRIMARY KEY (tenant_id,task_id)
);
CREATE INDEX trend_review_tasks_owner_catalog ON camery_trends.review_tasks(tenant_id,project_id,subject_id,task_id COLLATE "C");
REVOKE ALL ON camery_trends.review_tasks FROM PUBLIC;
