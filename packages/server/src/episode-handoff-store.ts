import type { Pool, PoolClient } from 'pg';
import {
  EpisodeApprovalAuditEventSchema,
  EpisodeApprovalServiceReceiptSchema,
  EPISODE_APPROVAL_SUBMISSION_BYTES,
  type EpisodeApprovalServiceReceipt,
  type EpisodeApprovalSubmissionCommand,
} from '@camery/ir/episode-approval-record';
import {
  EpisodeDeliveryServiceReceiptSchema,
  type EpisodeDeliveryServiceReceipt,
  type EpisodeDeliverySubmissionCommand,
} from '@camery/ir/episode-delivery';
import { freeze } from '@camery/methods';
import { authorize, parseIdentity, type SessionIdentity } from '@camery/access';
import { ProjectApplicationError } from './projects/intent-contracts.js';
import { projectCommandDigest } from './projects/project-command-data.js';
import type { EpisodeApprovalServiceBoundary } from './episode-approval-service.js';
import type {
  EpisodeApprovalActor,
  EpisodeApprovalAuthorizationPort,
  EpisodeApprovalScope,
  EpisodeApprovalStorePort,
} from './episode-approval-application.js';
import type {
  EpisodeDeliveryActor,
  EpisodeDeliveryAuthorizationPort,
  EpisodeDeliveryScope,
  EpisodeDeliveryStorePort,
} from './episode-delivery-application.js';

interface ApprovalRow {
  readonly tenant_id: string;
  readonly project_id: string;
  readonly request_key: string;
  readonly request_digest: string;
  readonly source_digest: string;
  readonly server_revision: string | number;
  readonly audit_event_digest: string;
  readonly receipt: unknown;
}

interface DeliveryRow {
  readonly tenant_id: string;
  readonly project_id: string;
  readonly request_key: string;
  readonly request_digest: string;
  readonly source_digest: string;
  readonly server_revision: string | number;
  readonly receipt: unknown;
}

async function withTransaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch {
    throw new ProjectApplicationError('STORAGE_FAILED', 'episode handoff connection');
  }
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* Preserve original error after rollback attempt. */
    }
    if (error instanceof ProjectApplicationError) throw error;
    throw new ProjectApplicationError('STORAGE_FAILED', 'episode handoff transaction');
  } finally {
    client.release();
  }
}

function parseApprovalRow(row: ApprovalRow, scope: EpisodeApprovalScope, requestKey: string): EpisodeApprovalServiceReceipt {
  const parsed = EpisodeApprovalServiceReceiptSchema.safeParse(row.receipt);
  if (
    !parsed.success ||
    row.tenant_id !== scope.tenantId ||
    row.project_id !== scope.projectId ||
    row.request_key !== requestKey ||
    parsed.data.requestKey !== requestKey ||
    parsed.data.requestDigest !== row.request_digest ||
    parsed.data.sourceDigest !== row.source_digest ||
    parsed.data.serverRevision !== String(row.server_revision) ||
    parsed.data.auditEventDigest !== row.audit_event_digest
  ) {
    throw new ProjectApplicationError('STORAGE_FAILED', 'stored episode approval receipt binding');
  }
  return freeze(parsed.data);
}

function parseDeliveryRow(row: DeliveryRow, scope: EpisodeDeliveryScope, requestKey: string): EpisodeDeliveryServiceReceipt {
  const parsed = EpisodeDeliveryServiceReceiptSchema.safeParse(row.receipt);
  if (
    !parsed.success ||
    row.tenant_id !== scope.tenantId ||
    row.project_id !== scope.projectId ||
    row.request_key !== requestKey ||
    parsed.data.requestKey !== requestKey ||
    parsed.data.requestDigest !== row.request_digest ||
    parsed.data.sourceDigest !== row.source_digest ||
    parsed.data.serverRevision !== String(row.server_revision)
  ) {
    throw new ProjectApplicationError('STORAGE_FAILED', 'stored episode delivery receipt binding');
  }
  return freeze(parsed.data);
}

function resolveProjectRole(principal: SessionIdentity, tenantId: string, projectId: string): EpisodeApprovalActor {
  const identity = parseIdentity(principal);
  authorize(identity, tenantId, projectId, 'candidate:review');
  const grant = identity.grants.find(item => item.projectId === projectId);
  if (!grant) throw new ProjectApplicationError('CONFLICT', 'missing project grant');
  return freeze({ id: identity.userId, role: grant.role });
}

/** Authorizer bridging an authenticated @camery/access principal into EpisodeApprovalApplication. */
export function createAccessApprovalAuthorizer(principal: SessionIdentity): EpisodeApprovalAuthorizationPort {
  return {
    async authorize(scope: EpisodeApprovalScope, _command: EpisodeApprovalSubmissionCommand): Promise<EpisodeApprovalActor> {
      const actor = resolveProjectRole(principal, scope.tenantId, scope.projectId);
      if (actor.id !== scope.authorId) {
        throw new ProjectApplicationError('CONFLICT', 'approval author mismatch');
      }
      return actor;
    },
  };
}

/** Authorizer bridging an authenticated @camery/access principal into EpisodeDeliveryApplication. */
export function createAccessDeliveryAuthorizer(principal: SessionIdentity): EpisodeDeliveryAuthorizationPort {
  return {
    async authorize(scope: EpisodeDeliveryScope, _command: EpisodeDeliverySubmissionCommand): Promise<EpisodeDeliveryActor> {
      const actor = resolveProjectRole(principal, scope.tenantId, scope.projectId);
      if (actor.id !== scope.authorId) {
        throw new ProjectApplicationError('CONFLICT', 'delivery author mismatch');
      }
      return actor;
    },
  };
}

/** PostgreSQL persistence adapter for formal episode approval receipts and audit events. */
export class PostgresEpisodeApprovalStore implements EpisodeApprovalStorePort {
  constructor(
    private readonly pool: Pool,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async read(scope: EpisodeApprovalScope, requestKey: string): Promise<EpisodeApprovalServiceReceipt | null> {
    return withTransaction(this.pool, async client => {
      const rows = await client.query<ApprovalRow>(
        'SELECT tenant_id, project_id, request_key, request_digest, source_digest, server_revision, audit_event_digest, receipt FROM camery_episode_handoff.approval_receipts WHERE tenant_id = $1 AND project_id = $2 AND request_key = $3',
        [scope.tenantId, scope.projectId, requestKey],
      );
      if (rows.rows.length === 0) return null;
      if (rows.rows.length !== 1) throw new ProjectApplicationError('STORAGE_FAILED', 'episode approval cardinality');
      return parseApprovalRow(rows.rows[0]!, scope, requestKey);
    });
  }

  async submit(
    scope: EpisodeApprovalScope,
    boundary: EpisodeApprovalServiceBoundary,
    actor: EpisodeApprovalActor,
  ): Promise<EpisodeApprovalServiceReceipt> {
    return withTransaction(this.pool, async client => {
      await client.query(
        'SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, 0::pg_catalog.int8))',
        [JSON.stringify(['camery_episode_handoff:approval', scope.tenantId, scope.projectId])],
      );
      const existing = await client.query<ApprovalRow>(
        'SELECT tenant_id, project_id, request_key, request_digest, source_digest, server_revision, audit_event_digest, receipt FROM camery_episode_handoff.approval_receipts WHERE tenant_id = $1 AND project_id = $2 AND request_key = $3',
        [scope.tenantId, scope.projectId, boundary.command.requestKey],
      );
      if (existing.rows.length === 1) {
        const stored = parseApprovalRow(existing.rows[0]!, scope, boundary.command.requestKey);
        if (stored.requestDigest !== boundary.requestDigest) {
          throw new ProjectApplicationError('CONFLICT', 'approval request key already belongs to another command');
        }
        return stored;
      }
      if (existing.rows.length > 1) {
        throw new ProjectApplicationError('STORAGE_FAILED', 'episode approval cardinality');
      }
      const seq = await client.query<{ next_revision: string }>(
        'SELECT (COALESCE(MAX(server_revision), 0) + 1)::text AS next_revision FROM camery_episode_handoff.approval_receipts WHERE tenant_id = $1 AND project_id = $2',
        [scope.tenantId, scope.projectId],
      );
      const nextRevision = seq.rows[0]?.next_revision;
      if (!nextRevision) throw new ProjectApplicationError('STORAGE_FAILED', 'episode approval revision sequence');

      const recordedAt = this.now();
      const verifiedAudit = EpisodeApprovalAuditEventSchema.parse({
        ...boundary.audit,
        recordedAt,
        reason: `Accepted episode approval by verified ${actor.role} (${actor.id}) at server revision ${nextRevision}.`,
      });
      const auditEventDigest = projectCommandDigest(
        verifiedAudit,
        EPISODE_APPROVAL_SUBMISSION_BYTES,
        'episode approval audit digest',
      );
      const receipt = EpisodeApprovalServiceReceiptSchema.parse({
        ...boundary.receipt,
        state: 'accepted',
        authorization: 'verified',
        serverRevision: nextRevision,
        auditEventDigest,
        receivedAt: recordedAt,
      });

      await client.query(
        'INSERT INTO camery_episode_handoff.approval_receipts(tenant_id, project_id, request_key, request_digest, source_digest, server_revision, actor_id, actor_role, audit_event_digest, receipt, audit_event, command) VALUES($1, $2, $3, $4, $5, $6::bigint, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb)',
        [
          scope.tenantId,
          scope.projectId,
          receipt.requestKey,
          receipt.requestDigest,
          receipt.sourceDigest,
          nextRevision,
          actor.id,
          actor.role,
          auditEventDigest,
          JSON.stringify(receipt),
          JSON.stringify(verifiedAudit),
          JSON.stringify(boundary.command),
        ],
      );
      return freeze(receipt);
    });
  }
}

/** PostgreSQL persistence adapter for formal episode delivery submission receipts. */
export class PostgresEpisodeDeliveryStore implements EpisodeDeliveryStorePort {
  constructor(private readonly pool: Pool) {}

  async read(scope: EpisodeDeliveryScope, requestKey: string): Promise<EpisodeDeliveryServiceReceipt | null> {
    return withTransaction(this.pool, async client => {
      const rows = await client.query<DeliveryRow>(
        'SELECT tenant_id, project_id, request_key, request_digest, source_digest, server_revision, receipt FROM camery_episode_handoff.delivery_receipts WHERE tenant_id = $1 AND project_id = $2 AND request_key = $3',
        [scope.tenantId, scope.projectId, requestKey],
      );
      if (rows.rows.length === 0) return null;
      if (rows.rows.length !== 1) throw new ProjectApplicationError('STORAGE_FAILED', 'episode delivery cardinality');
      return parseDeliveryRow(rows.rows[0]!, scope, requestKey);
    });
  }

  async submit(
    scope: EpisodeDeliveryScope,
    command: EpisodeDeliverySubmissionCommand,
    requestDigest: string,
    actor: EpisodeDeliveryActor,
  ): Promise<EpisodeDeliveryServiceReceipt> {
    return withTransaction(this.pool, async client => {
      await client.query(
        'SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, 0::pg_catalog.int8))',
        [JSON.stringify(['camery_episode_handoff:delivery', scope.tenantId, scope.projectId])],
      );
      const existing = await client.query<DeliveryRow>(
        'SELECT tenant_id, project_id, request_key, request_digest, source_digest, server_revision, receipt FROM camery_episode_handoff.delivery_receipts WHERE tenant_id = $1 AND project_id = $2 AND request_key = $3',
        [scope.tenantId, scope.projectId, command.requestKey],
      );
      if (existing.rows.length === 1) {
        const stored = parseDeliveryRow(existing.rows[0]!, scope, command.requestKey);
        if (stored.requestDigest !== requestDigest) {
          throw new ProjectApplicationError('CONFLICT', 'episode delivery request key already belongs to another command');
        }
        return stored;
      }
      if (existing.rows.length > 1) {
        throw new ProjectApplicationError('STORAGE_FAILED', 'episode delivery cardinality');
      }
      const seq = await client.query<{ next_revision: string }>(
        'SELECT (COALESCE(MAX(server_revision), 0) + 1)::text AS next_revision FROM camery_episode_handoff.delivery_receipts WHERE tenant_id = $1 AND project_id = $2',
        [scope.tenantId, scope.projectId],
      );
      const nextRevision = seq.rows[0]?.next_revision;
      if (!nextRevision) throw new ProjectApplicationError('STORAGE_FAILED', 'episode delivery revision sequence');

      const receipt = EpisodeDeliveryServiceReceiptSchema.parse({
        contractVersion: 1,
        operation: 'episode_delivery_submission',
        requestKey: command.requestKey,
        requestDigest,
        sourceDigest: command.sourceDigest,
        episode: command.episode,
        rendition: command.rendition,
        state: 'accepted',
        authorization: 'verified',
        serverRevision: nextRevision,
        meaning: 'episode_delivery_service_receipt',
      });

      await client.query(
        'INSERT INTO camery_episode_handoff.delivery_receipts(tenant_id, project_id, request_key, request_digest, source_digest, server_revision, actor_id, actor_role, receipt, command) VALUES($1, $2, $3, $4, $5, $6::bigint, $7, $8, $9::jsonb, $10::jsonb)',
        [
          scope.tenantId,
          scope.projectId,
          receipt.requestKey,
          receipt.requestDigest,
          receipt.sourceDigest,
          nextRevision,
          actor.id,
          actor.role,
          JSON.stringify(receipt),
          JSON.stringify(command),
        ],
      );
      return freeze(receipt);
    });
  }
}
