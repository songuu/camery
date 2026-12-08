-- Original action intents and acknowledgements, not another execution queue.
CREATE TABLE camery_integrations.task_recovery_receipts (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL,
  request_key text NOT NULL, generation_id text NOT NULL, command_digest text NOT NULL,
  intent jsonb NOT NULL CHECK(jsonb_typeof(intent)='object'), intent_digest text NOT NULL,
  receipt jsonb, receipt_digest text,
  PRIMARY KEY(tenant_id,project_id,subject_id,request_key),
  FOREIGN KEY(tenant_id,project_id,generation_id) REFERENCES camery_integrations.generation_jobs(tenant_id,project_id,generation_id),
  CHECK((receipt IS NULL)=(receipt_digest IS NULL)),
  CHECK(receipt IS NULL OR jsonb_typeof(receipt)='object')
);
