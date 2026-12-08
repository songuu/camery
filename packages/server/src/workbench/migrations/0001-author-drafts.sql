CREATE SCHEMA IF NOT EXISTS camery_workbench;

CREATE TABLE camery_workbench.drafts (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  author_id text NOT NULL,
  native_tenant_id text NOT NULL,
  native_project_id text NOT NULL,
  draft_id text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  body_digest text NOT NULL CHECK (body_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  archived_at timestamptz,
  PRIMARY KEY (tenant_id, project_id, author_id, draft_id),
  CHECK (updated_at >= created_at),
  CHECK (archived_at IS NULL OR archived_at BETWEEN created_at AND updated_at)
);
CREATE INDEX drafts_author_discovery ON camery_workbench.drafts
  (tenant_id, project_id, author_id, created_at DESC, draft_id DESC);

-- Receipts outlive a future explicit deletion. A retry must recover its original revision even after later saves.
CREATE TABLE camery_workbench.request_receipts (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  author_id text NOT NULL,
  operation text NOT NULL CHECK (operation = 'draft_put'),
  request_key text NOT NULL,
  native_tenant_id text NOT NULL,
  native_project_id text NOT NULL,
  request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, project_id, author_id, operation, request_key)
);
