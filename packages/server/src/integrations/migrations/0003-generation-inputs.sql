CREATE TABLE camery_integrations.input_transfers (
  tenant_id text NOT NULL, project_id text NOT NULL, subject_id text NOT NULL, prepare_key text NOT NULL, link_id text NOT NULL,
  command_digest text NOT NULL, record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'), record_digest text NOT NULL,
  fence bigint NOT NULL CHECK(fence>0), owner_id text, lease_until timestamptz,
  PRIMARY KEY(tenant_id,project_id,subject_id,prepare_key),
  FOREIGN KEY(tenant_id,project_id,subject_id,link_id) REFERENCES camery_workbench.generation_links(tenant_id,project_id,author_id,link_id),
  CHECK((owner_id IS NULL)=(lease_until IS NULL))
);
