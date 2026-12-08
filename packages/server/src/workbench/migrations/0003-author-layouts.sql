CREATE TABLE camery_workbench.layouts (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  author_id text NOT NULL,
  native_tenant_id text NOT NULL,
  native_project_id text NOT NULL,
  episode_id text NOT NULL,
  rendition_id text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  body_digest text NOT NULL CHECK (body_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, project_id, author_id, episode_id, rendition_id),
  CHECK (updated_at >= created_at)
);

-- A layout receipt survives later layout replacement; replay recovers the original acknowledged revision.
CREATE TABLE camery_workbench.layout_receipts (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  author_id text NOT NULL,
  request_key text NOT NULL,
  native_tenant_id text NOT NULL,
  native_project_id text NOT NULL,
  request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, project_id, author_id, request_key)
);
