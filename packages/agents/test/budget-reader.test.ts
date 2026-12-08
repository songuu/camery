import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { digest } from '@camery/methods';
import { createWorkbenchAgentDefinition, WORKBENCH_AGENT_TOOL_NAMES } from '../src/workbench-profile.js';
import { PostgresBudgetReadStore } from '../src/node/budget-reader.js';
import { budgetTaskFingerprint } from '../src/node/budgets.js';

describe('createWorkbenchAgentDefinition', () => {
  const validTools = WORKBENCH_AGENT_TOOL_NAMES.map((id, index) => ({
    id,
    version: '1.0.0',
    digest: String(index + 1).repeat(64).slice(0, 64),
  }));

  it('creates a bounded shot-field editing agent definition with exact ordered tools', () => {
    const def = createWorkbenchAgentDefinition({ tools: validTools, maxTokens: 5000, maxCostMicros: 10000, currency: 'CNY' });
    expect(def.id).toBe('workbench-shot-editor');
    expect(def.tools).toEqual(validTools);
    expect(def.writeKinds).toEqual(['workbench-shot-fields']);
    expect(def.budget.maxSteps).toBe(12);
  });

  it('rejects missing, reordered, or wrong-version tool bindings', () => {
    expect(() => createWorkbenchAgentDefinition({ tools: validTools.slice(0, 2), maxTokens: 100, maxCostMicros: 100, currency: 'CNY' })).toThrow('TOOL_BINDING');
    expect(() => createWorkbenchAgentDefinition({ tools: [...validTools].reverse(), maxTokens: 100, maxCostMicros: 100, currency: 'CNY' })).toThrow('TOOL_BINDING');
    expect(() => createWorkbenchAgentDefinition({ tools: [{ ...validTools[0]!, version: '2.0.0' }, ...validTools.slice(1)], maxTokens: 100, maxCostMicros: 100, currency: 'CNY' })).toThrow('TOOL_BINDING');
  });
});

describe('PostgresBudgetReadStore', () => {
  const projectDef = { tenantId: 'tenant-1', projectId: 'proj-1', currency: 'CNY', limits: { steps: 100, tokens: 10000, costMicros: 50000 } };
  const projectRow = {
    tenant_id: 'tenant-1',
    project_id: 'proj-1',
    currency: 'CNY',
    limit_steps: '100',
    limit_tokens: '10000',
    limit_cost: '50000',
    definition_digest: digest(projectDef),
  };
  const aggregatesRow = {
    total: '2',
    held_count: '1',
    settled_count: '1',
    held_steps: '10',
    held_tokens: '1000',
    held_cost: '5000',
    settled_steps: '5',
    settled_tokens: '2000',
    settled_cost: '10000',
    last_event: '3',
    event_count: '3',
  };

  function makePool(responses: Array<{ rows: unknown[] }>, options?: { connectFail?: boolean; rollbackFail?: boolean }) {
    let idx = 0;
    const query = vi.fn(async (sql: string) => {
      if (sql.startsWith('BEGIN') || sql.startsWith('COMMIT')) return { rows: [] };
      if (sql.startsWith('ROLLBACK')) {
        if (options?.rollbackFail) throw new Error('rollback failed');
        return { rows: [] };
      }
      return responses[idx++] ?? { rows: [] };
    });
    const release = vi.fn();
    const client = { query, release } as unknown as PoolClient;
    const pool = {
      connect: vi.fn(async () => {
        if (options?.connectFail) throw new Error('connect failed');
        return client;
      }),
    } as unknown as Pool;
    return { pool, client, query, release };
  }

  it('reads project snapshot, aggregateOnly ranges, and verified allocation pages', async () => {
    const summaryOnly = makePool([{ rows: [projectRow] }, { rows: [aggregatesRow] }]);
    const store = new PostgresBudgetReadStore(summaryOnly.pool);
    const snap = await store.readProject({ tenantId: 'tenant-1', projectId: 'proj-1' });
    expect(snap.total).toBe('2');
    expect(snap.snapshot.used).toEqual({ steps: '15', tokens: '3000', costMicros: '15000' });
    expect(snap.snapshot.remaining).toEqual({ steps: '85', tokens: '7000', costMicros: '35000' });
    expect(snap.snapshot.debt).toEqual({ steps: '0', tokens: '0', costMicros: '0' });
    expect(summaryOnly.release).toHaveBeenCalledOnce();

    const aggPool = makePool([{ rows: [projectRow] }, { rows: [aggregatesRow] }, { rows: [aggregatesRow] }]);
    const aggResult = await new PostgresBudgetReadStore(aggPool.pool).readProject(
      { tenantId: 'tenant-1', projectId: 'proj-1' },
      { limit: 10, state: 'held', aggregateOnly: true },
    );
    expect(aggResult.range?.selection.state).toBe('held');
    expect(aggResult.items).toEqual([]);

    const taskRow = {
      tenant_id: 'tenant-1',
      task_id: 'task-1',
      workflow: 'wf',
      version: 1,
      input: { x: 1 },
      max_attempts: 3,
      enqueue_identity: '2026-11-10T00:00:00.000000',
      status: 'succeeded',
    };
    const fp = budgetTaskFingerprint(taskRow);
    const confirmation = {
      actorId: 'actor-1',
      receiptId: 'receipt-1',
      reference: 'ref-1',
      actual: { steps: 5, tokens: 2000, costMicros: 10000 },
    };
    const settlementDigest = digest({ tenantId: 'tenant-1', projectId: 'proj-1', taskId: 'task-1', allocationId: 'alloc-1', ...confirmation });
    const allocRow = {
      tenant_id: 'tenant-1',
      project_id: 'proj-1',
      allocation_id: 'alloc-1',
      task_id: 'task-1',
      task_fingerprint: fp,
      agent: { id: 'producer', version: '1.0.0', digest: 'c'.repeat(64) },
      state: 'settled',
      reserved_steps: '10',
      reserved_tokens: '1000',
      reserved_cost: '5000',
      actual_steps: '5',
      actual_tokens: '2000',
      actual_cost: '10000',
      actor_id: 'actor-1',
      receipt_id: 'receipt-1',
      reference: 'ref-1',
      settlement_digest: settlementDigest,
      durable_tenant_id: 'tenant-1',
      durable_task_id: 'task-1',
      workflow: 'wf',
      version: 1,
      input: { x: 1 },
      max_attempts: 3,
      enqueue_identity: '2026-11-10T00:00:00.000000',
      status: 'succeeded',
      attempts: 1,
      fence: 1,
    };
    const pagePool = makePool([{ rows: [projectRow] }, { rows: [{ ...aggregatesRow, held_steps: '120' }] }, { rows: [aggregatesRow] }, { rows: [allocRow, allocRow] }]);
    const pageResult = await new PostgresBudgetReadStore(pagePool.pool).readProject(
      { tenantId: 'tenant-1', projectId: 'proj-1' },
      { limit: 1, agentId: 'producer', taskId: 'task-1', afterAllocationId: 'alloc-0' },
    );
    expect(pageResult.items).toHaveLength(1);
    expect(pageResult.hasMore).toBe(true);
    expect(pageResult.snapshot.debt.steps).toBe('25');

    // Reject corrupted settlement digest
    const badSettlementPool = makePool([{ rows: [projectRow] }, { rows: [aggregatesRow] }, { rows: [aggregatesRow] }, { rows: [{ ...allocRow, settlement_digest: 'd'.repeat(64) }] }]);
    await expect(new PostgresBudgetReadStore(badSettlementPool.pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' }, { limit: 1 })).rejects.toMatchObject({ code: 'BUDGET_DATA_CORRUPT' });

    // Reject mismatched task fingerprint
    const badFpPool = makePool([{ rows: [projectRow] }, { rows: [aggregatesRow] }, { rows: [aggregatesRow] }, { rows: [{ ...allocRow, task_fingerprint: 'e'.repeat(64) }] }]);
    await expect(new PostgresBudgetReadStore(badFpPool.pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' }, { limit: 1 })).rejects.toMatchObject({ code: 'BUDGET_DATA_CORRUPT' });
  });

  it('handles missing project, corrupt aggregates, connection errors, and rollback failures', async () => {
    await expect(new PostgresBudgetReadStore(makePool([], { connectFail: true }).pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' })).rejects.toMatchObject({ code: 'BUDGET_STORAGE_FAILED' });
    await expect(new PostgresBudgetReadStore(makePool([{ rows: [] }]).pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' })).rejects.toMatchObject({ code: 'PROJECT_BUDGET_NOT_FOUND' });
    await expect(new PostgresBudgetReadStore(makePool([{ rows: [projectRow] }, { rows: [] }]).pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' })).rejects.toMatchObject({ code: 'BUDGET_DATA_CORRUPT' });
    await expect(new PostgresBudgetReadStore(makePool([{ rows: [projectRow] }, { rows: [{ ...aggregatesRow, total: '99' }] }]).pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' })).rejects.toMatchObject({ code: 'BUDGET_DATA_CORRUPT' });
    await expect(new PostgresBudgetReadStore(makePool([{ rows: [projectRow] }, { rows: [{ ...aggregatesRow, held_steps: 'bad' }] }]).pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' })).rejects.toMatchObject({ code: 'BUDGET_DATA_CORRUPT' });
    await expect(new PostgresBudgetReadStore(makePool([{ rows: [projectRow] }, { rows: [aggregatesRow] }, { rows: [] }]).pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' }, { limit: 5 })).rejects.toMatchObject({ code: 'BUDGET_DATA_CORRUPT' });
    await expect(new PostgresBudgetReadStore(makePool([{ rows: [projectRow] }, { rows: [aggregatesRow] }, { rows: [{ ...aggregatesRow, total: '99' }] }]).pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' }, { limit: 5 })).rejects.toMatchObject({ code: 'BUDGET_DATA_CORRUPT' });
    await expect(new PostgresBudgetReadStore(makePool([{ rows: [] }], { rollbackFail: true }).pool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' })).rejects.toMatchObject({ code: 'BUDGET_STORAGE_FAILED' });
    // Unexpected generic SQL error inside transaction -> BUDGET_STORAGE_FAILED
    const throwingPool = {
      connect: vi.fn(async () => ({
        query: vi.fn(async (sql: string) => {
          if (sql.startsWith('BEGIN') || sql.startsWith('ROLLBACK')) return { rows: [] };
          throw new Error('unexpected pg fault');
        }),
        release: vi.fn(),
      })),
    } as unknown as Pool;
    await expect(new PostgresBudgetReadStore(throwingPool).readProject({ tenantId: 'tenant-1', projectId: 'proj-1' })).rejects.toMatchObject({ code: 'BUDGET_STORAGE_FAILED' });
  });
});
