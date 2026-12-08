CREATE TABLE camery_workbench.draft_lifecycle_receipts (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  author_id text NOT NULL,
  native_tenant_id text NOT NULL,
  native_project_id text NOT NULL,
  draft_id text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('draft_archive', 'draft_delete')),
  request_key text NOT NULL,
  request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id, project_id, author_id, operation, request_key)
);

-- Retired author IDs cannot be recreated as revision 1 while old receipts and candidate origins still refer to them.
CREATE TABLE camery_workbench.draft_tombstones (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  author_id text NOT NULL,
  native_tenant_id text NOT NULL,
  native_project_id text NOT NULL,
  draft_id text NOT NULL,
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id, project_id, author_id, draft_id)
);

-- Storage boundary for the future trusted LIN registration, not an execution or retry ledger.
-- No runtime producer exists yet; adding one must persist the complete strict input before external prepare.
CREATE TABLE camery_workbench.generation_links (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  author_id text NOT NULL,
  native_tenant_id text NOT NULL,
  native_project_id text NOT NULL,
  draft_id text NOT NULL,
  draft_revision bigint NOT NULL CHECK (draft_revision > 0),
  body_digest text NOT NULL CHECK (body_digest ~ '^[a-f0-9]{64}$'),
  link_id text NOT NULL,
  prepare_key text NOT NULL,
  submit_key text NOT NULL,
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id, project_id, author_id, link_id),
  UNIQUE (tenant_id, project_id, author_id, draft_id, draft_revision),
  UNIQUE (tenant_id, project_id, author_id, prepare_key),
  UNIQUE (tenant_id, project_id, author_id, submit_key),
  CONSTRAINT generation_links_draft FOREIGN KEY (tenant_id, project_id, author_id, draft_id)
    REFERENCES camery_workbench.drafts(tenant_id, project_id, author_id, draft_id) ON DELETE RESTRICT
);
