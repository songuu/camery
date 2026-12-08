CREATE SCHEMA IF NOT EXISTS camery_comments;
CREATE TABLE camery_comments.line_threads (
  tenant_id text NOT NULL, project_id text NOT NULL, native_project_id text NOT NULL, thread_id text NOT NULL,
  line_id text NOT NULL, line_version bigint NOT NULL CHECK (line_version>0),
  revision bigint NOT NULL CHECK (revision>0), status text NOT NULL CHECK (status IN ('open','resolved')),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  record jsonb NOT NULL, record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,project_id,thread_id)
);
CREATE TABLE camery_comments.line_operations (
  tenant_id text NOT NULL, project_id text NOT NULL, operation_id text NOT NULL, thread_id text NOT NULL,
  actor_id text NOT NULL, request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  operation jsonb NOT NULL, receipt jsonb NOT NULL,
  receipt_digest text NOT NULL CHECK (receipt_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,project_id,operation_id),
  FOREIGN KEY (tenant_id,project_id,thread_id) REFERENCES camery_comments.line_threads(tenant_id,project_id,thread_id)
);
CREATE INDEX line_comment_threads_page ON camery_comments.line_threads(tenant_id,project_id,created_at DESC,thread_id DESC);
CREATE INDEX line_comment_threads_target ON camery_comments.line_threads(tenant_id,project_id,line_id,status,created_at DESC,thread_id DESC);
