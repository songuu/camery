CREATE TABLE camery_projects.screenplay_productions (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  production_id text NOT NULL,
  author_id text NOT NULL,
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record)='object' AND octet_length(record::text)<=131072),
  PRIMARY KEY (tenant_id,project_id,production_id),
  FOREIGN KEY (tenant_id,project_id) REFERENCES camery_projects.projects(tenant_id,project_id)
);
REVOKE ALL ON camery_projects.screenplay_productions FROM PUBLIC;
