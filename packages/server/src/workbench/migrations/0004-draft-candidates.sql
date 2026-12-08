-- Registration shares the candidate-intent transaction. Provenance outlives later draft deletion or edits.
CREATE TABLE camery_workbench.draft_candidate_links (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  author_id text NOT NULL,
  native_tenant_id text NOT NULL,
  native_project_id text NOT NULL,
  draft_id text NOT NULL,
  draft_revision bigint NOT NULL CHECK (draft_revision > 0),
  application_id text NOT NULL,
  candidate_id text NOT NULL,
  discovery_sequence bigint GENERATED ALWAYS AS IDENTITY,
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id, project_id, author_id, application_id),
  UNIQUE (tenant_id, project_id, author_id, candidate_id)
);
CREATE INDEX draft_candidates_discovery ON camery_workbench.draft_candidate_links
  (tenant_id, project_id, author_id, draft_id, discovery_sequence DESC);
