import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import type { SessionIdentity, SessionStore } from '@camery/access';
import {
  prepareEpisodeApprovalSubmission,
  type EpisodeApprovalRecord,
  type EpisodeApprovalServiceReceipt,
} from '@camery/ir/episode-approval-record';
import type {
  EpisodeDeliveryServiceReceipt,
  EpisodeDeliverySubmissionCommand,
} from '@camery/ir/episode-delivery';
import { createApplication } from '../src/app.js';
import {
  PostgresEpisodeApprovalStore,
  PostgresEpisodeDeliveryStore,
} from '../src/episode-handoff-store.js';
import type { EpisodeApprovalStorePort } from '../src/episode-approval-application.js';
import type { EpisodeDeliveryStorePort } from '../src/episode-delivery-application.js';
import { migrateEpisodeHandoff } from '../src/episode-handoff-migrate.js';
import { ProjectApplicationError } from '../src/projects/intent-contracts.js';

const TENANT = 'tenant-handoff';
const PROJECT = 'project-handoff';
const REVIEWER_TOKEN = 'cmry_' + 'R'.repeat(43);
const VIEWER_TOKEN = 'cmry_' + 'V'.repeat(43);
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

function sampleApprovalRecord(sourceDigest = 'a'.repeat(64)): EpisodeApprovalRecord {
  return {
    contractVersion: 1,
    ruleVersion: 'episode-approval-record-v1',
    sourceDigest,
    episode: { id: 'ep_01', version: 1 },
    rendition: { id: 'ren_01', version: 1 },
    decisions: [
      {
        key: 'scriptFinal',
        state: 'approved',
        actorId: 'user-reviewer',
        role: 'reviewer',
        reason: 'Final script approved for handoff',
        recordedAt: '2026-12-08T10:00:00.000Z',
        evidenceDigest: 'b'.repeat(64),
      },
      { key: 'directorReview', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
      { key: 'producerBudget', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
      { key: 'legalSignoff', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
      { key: 'designPartner', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
      { key: 'runtimeAcceptance', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
    ],
    approvalDigest: sourceDigest,
    meaning: 'approval_record_only_no_release_or_adoption',
  };
}

function sampleDeliveryCommand(requestKey = 'del-req-1', sourceDigest = 'c'.repeat(64)): EpisodeDeliverySubmissionCommand {
  return {
    contractVersion: 1,
    operation: 'episode_delivery_submission',
    requestKey,
    sourceDigest,
    episode: { id: 'ep_01', version: 1 },
    rendition: { id: 'ren_01', version: 1 },
    format: 'fcpxml',
    action: 'submit_for_review',
    reason: 'Ready for NLE handoff verification',
    authorization: 'not_evaluated',
    dispatch: 'not_requested',
    meaning: 'episode_delivery_submission_command_declaration_only',
  };
}

function createMemorySessionStore(): SessionStore {
  const sessions = new Map<string, SessionIdentity>([
    [
      sha256(REVIEWER_TOKEN),
      {
        tenantId: TENANT,
        userId: 'user-reviewer',
        sessionId: 'sess-reviewer',
        grants: [{ projectId: PROJECT, role: 'reviewer' }],
      },
    ],
    [
      sha256(VIEWER_TOKEN),
      {
        tenantId: TENANT,
        userId: 'user-viewer',
        sessionId: 'sess-viewer',
        grants: [{ projectId: PROJECT, role: 'viewer' }],
      },
    ],
  ]);
  return {
    async lookup(tenantId: string, tokenHash: string) {
      const found = sessions.get(tokenHash);
      return found && found.tenantId === tenantId ? found : null;
    },
    async revoke(_tenantId: string, sessionId: string) {
      for (const [k, v] of sessions) if (v.sessionId === sessionId) sessions.delete(k);
    },
  };
}

function createMemoryHandoffStores() {
  const approvalMap = new Map<string, EpisodeApprovalServiceReceipt>();
  const deliveryMap = new Map<string, EpisodeDeliveryServiceReceipt>();
  let approvalSeq = 0;
  let deliverySeq = 0;

  const approvals: EpisodeApprovalStorePort = {
    async read(scope, requestKey) {
      return approvalMap.get(`${scope.tenantId}:${scope.projectId}:${requestKey}`) ?? null;
    },
    async submit(scope, boundary) {
      const k = `${scope.tenantId}:${scope.projectId}:${boundary.command.requestKey}`;
      const existing = approvalMap.get(k);
      if (existing) return existing;
      approvalSeq += 1;
      const receipt: EpisodeApprovalServiceReceipt = {
        ...boundary.receipt,
        state: 'accepted',
        authorization: 'verified',
        serverRevision: String(approvalSeq),
        auditEventDigest: 'd'.repeat(64),
        receivedAt: '2026-12-08T10:05:00.000Z',
      };
      approvalMap.set(k, receipt);
      return receipt;
    },
  };

  const deliveries: EpisodeDeliveryStorePort = {
    async read(scope, requestKey) {
      return deliveryMap.get(`${scope.tenantId}:${scope.projectId}:${requestKey}`) ?? null;
    },
    async submit(scope, command, requestDigest) {
      const k = `${scope.tenantId}:${scope.projectId}:${command.requestKey}`;
      const existing = deliveryMap.get(k);
      if (existing) return existing;
      deliverySeq += 1;
      const receipt: EpisodeDeliveryServiceReceipt = {
        contractVersion: 1,
        operation: 'episode_delivery_submission',
        requestKey: command.requestKey,
        requestDigest,
        sourceDigest: command.sourceDigest,
        episode: command.episode,
        rendition: command.rendition,
        state: 'accepted',
        authorization: 'verified',
        serverRevision: String(deliverySeq),
        meaning: 'episode_delivery_service_receipt',
      };
      deliveryMap.set(k, receipt);
      return receipt;
    },
  };

  return { approvals, deliveries };
}

describe('EpisodeHandoff HTTP & store wiring', () => {
  it('enforces RBAC, Idempotency-Key, idempotent replay, conflict detection, and receipt reads over HTTP', async () => {
    const stores = createMemoryHandoffStores();
    const app = await createApplication({
      tenantId: TENANT,
      store: createMemorySessionStore(),
      episodeHandoff: { tenantId: TENANT, ...stores },
    });
    const fastify = app.getHttpAdapter().getInstance();
    try {
      const approvalCmd = prepareEpisodeApprovalSubmission(sampleApprovalRecord(), 'app-req-1');

      // 1. Unauthenticated rejected with 401
      const unauth = await fastify.inject({
        method: 'POST',
        url: `/api/v1/projects/${PROJECT}/episode-approvals/submit`,
        headers: { 'idempotency-key': 'app-req-1' },
        payload: approvalCmd,
      });
      expect(unauth.statusCode).toBe(401);

      // 2. Viewer (project:read only) rejected with 403 on submit
      const forbidden = await fastify.inject({
        method: 'POST',
        url: `/api/v1/projects/${PROJECT}/episode-approvals/submit`,
        headers: { authorization: `Bearer ${VIEWER_TOKEN}`, 'idempotency-key': 'app-req-1' },
        payload: approvalCmd,
      });
      expect(forbidden.statusCode).toBe(403);

      // 3. Missing or mismatched Idempotency-Key rejected with 400
      const badKey = await fastify.inject({
        method: 'POST',
        url: `/api/v1/projects/${PROJECT}/episode-approvals/submit`,
        headers: { authorization: `Bearer ${REVIEWER_TOKEN}`, 'idempotency-key': 'wrong-key' },
        payload: approvalCmd,
      });
      expect(badKey.statusCode).toBe(400);

      // 4. Reviewer submits approval -> 201 with accepted + verified receipt
      const submitted = await fastify.inject({
        method: 'POST',
        url: `/api/v1/projects/${PROJECT}/episode-approvals/submit`,
        headers: { authorization: `Bearer ${REVIEWER_TOKEN}`, 'idempotency-key': 'app-req-1' },
        payload: approvalCmd,
      });
      expect(submitted.statusCode).toBe(201);
      const body = submitted.json() as { data: EpisodeApprovalServiceReceipt; requestId: string };
      expect(body.data.state).toBe('accepted');
      expect(body.data.authorization).toBe('verified');
      expect(body.data.serverRevision).toBe('1');
      expect(body.data.auditEventDigest).toHaveLength(64);

      // 5. Idempotent replay returns exact same receipt without bumping revision
      const replayed = await fastify.inject({
        method: 'POST',
        url: `/api/v1/projects/${PROJECT}/episode-approvals/submit`,
        headers: { authorization: `Bearer ${REVIEWER_TOKEN}`, 'idempotency-key': 'app-req-1' },
        payload: approvalCmd,
      });
      expect(replayed.statusCode).toBe(201);
      expect(replayed.json().data).toEqual(body.data);

      // 6. Conflicting payload under same requestKey -> 409 CONFLICT
      const conflictCmd = prepareEpisodeApprovalSubmission(sampleApprovalRecord('e'.repeat(64)), 'app-req-1');
      const conflict = await fastify.inject({
        method: 'POST',
        url: `/api/v1/projects/${PROJECT}/episode-approvals/submit`,
        headers: { authorization: `Bearer ${REVIEWER_TOKEN}`, 'idempotency-key': 'app-req-1' },
        payload: conflictCmd,
      });
      expect(conflict.statusCode).toBe(409);

      // 7. Viewer can read persisted receipt (200) and gets 404 for unknown key
      const readOk = await fastify.inject({
        method: 'GET',
        url: `/api/v1/projects/${PROJECT}/episode-approvals/receipts/app-req-1`,
        headers: { authorization: `Bearer ${VIEWER_TOKEN}` },
      });
      expect(readOk.statusCode).toBe(200);
      expect(readOk.json().data).toEqual(body.data);

      const readMissing = await fastify.inject({
        method: 'GET',
        url: `/api/v1/projects/${PROJECT}/episode-approvals/receipts/missing-key`,
        headers: { authorization: `Bearer ${VIEWER_TOKEN}` },
      });
      expect(readMissing.statusCode).toBe(404);

      // 8. Delivery submit + replay + conflict + read
      const deliveryCmd = sampleDeliveryCommand('del-req-1');
      const delSub = await fastify.inject({
        method: 'POST',
        url: `/api/v1/projects/${PROJECT}/episode-deliveries/submit`,
        headers: { authorization: `Bearer ${REVIEWER_TOKEN}`, 'idempotency-key': 'del-req-1' },
        payload: deliveryCmd,
      });
      expect(delSub.statusCode).toBe(201);
      const delBody = delSub.json() as { data: EpisodeDeliveryServiceReceipt; requestId: string };
      expect(delBody.data.state).toBe('accepted');
      expect(delBody.data.authorization).toBe('verified');
      expect(delBody.data.serverRevision).toBe('1');

      const delConflict = await fastify.inject({
        method: 'POST',
        url: `/api/v1/projects/${PROJECT}/episode-deliveries/submit`,
        headers: { authorization: `Bearer ${REVIEWER_TOKEN}`, 'idempotency-key': 'del-req-1' },
        payload: { ...deliveryCmd, format: 'otio' },
      });
      expect(delConflict.statusCode).toBe(409);

      const delRead = await fastify.inject({
        method: 'GET',
        url: `/api/v1/projects/${PROJECT}/episode-deliveries/receipts/del-req-1`,
        headers: { authorization: `Bearer ${VIEWER_TOKEN}` },
      });
      expect(delRead.statusCode).toBe(200);
      expect(delRead.json().data).toEqual(delBody.data);

      const delMissing = await fastify.inject({
        method: 'GET',
        url: `/api/v1/projects/${PROJECT}/episode-deliveries/receipts/absent-key`,
        headers: { authorization: `Bearer ${VIEWER_TOKEN}` },
      });
      expect(delMissing.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('rejects tenant mismatch in createApplication and guards storage failures in Postgres stores & migration', async () => {
    const stores = createMemoryHandoffStores();
    await expect(
      createApplication({
        tenantId: TENANT,
        store: createMemorySessionStore(),
        episodeHandoff: { tenantId: 'other-tenant', ...stores },
      }),
    ).rejects.toThrow('Episode handoff tenant mismatch');

    // Connection failure wraps cleanly into STORAGE_FAILED
    const brokenPool = { connect: vi.fn(async () => { throw new Error('db down'); }) } as unknown as Pool;
    const pgApprovals = new PostgresEpisodeApprovalStore(brokenPool);
    const pgDeliveries = new PostgresEpisodeDeliveryStore(brokenPool);
    const scope = { tenantId: TENANT, projectId: PROJECT, authorId: 'user-reviewer' };
    await expect(pgApprovals.read(scope, 'req-1')).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(pgDeliveries.read(scope, 'req-1')).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    // Migration checksum mismatch throws STORAGE_FAILED and rolls back
    const queries: string[] = [];
    const badMigPool = {
      connect: vi.fn(async () => ({
        query: vi.fn(async (sql: string) => {
          queries.push(sql);
          if (sql.includes('SELECT version, checksum')) {
            return { rows: [{ version: 1, checksum: '0'.repeat(64) }] };
          }
          return { rows: [] };
        }),
        release: vi.fn(),
      })),
    } as unknown as Pool;
    await expect(migrateEpisodeHandoff(badMigPool)).rejects.toBeInstanceOf(ProjectApplicationError);
    expect(queries).toContain('ROLLBACK');
  });
});
