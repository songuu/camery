import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import {
  lockContinuityProject,
  readContinuitySource,
  readContinuityNativeAdoption,
  resolveContinuityNativePredecessor,
} from '../src/continuity/node/source.js';
import { fixtureId, makePackage } from '../../ir/test/fixtures.js';

describe('continuity/node/source branch edges', () => {
  const scope = { tenantId: 'tenant-1', projectId: 'project-1' };
  const pkgWithEpisodes = structuredClone(makePackage());
  const pkg = pkgWithEpisodes;
  const target = { tenantId: fixtureId('formal-t'), projectId: pkg.project.id };
  const ep1 = pkg.episodes[0]!.id;
  const ep2 = pkg.episodes[1]!.id;
  const f = { id: fixtureId };

  function makeClient(impl: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }>) {
    return { query: vi.fn(impl) } as unknown as PoolClient;
  }

  it('guards lockContinuityProject header cardinality, column validation, integer parsing, and opaque errors', async () => {
    await expect(lockContinuityProject(makeClient(async () => ({ rows: [] })), target)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(lockContinuityProject(makeClient(async () => ({ rows: [{}, {}] })), target)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(
      lockContinuityProject(
        makeClient(async () => ({
          rows: [{ tenant_id: 'wrong', project_id: target.projectId, package_id: pkg.package_id, head_revision: 1, write_version: 1 }],
        })),
        target,
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(
      lockContinuityProject(
        makeClient(async () => ({
          rows: [{ tenant_id: target.tenantId, project_id: target.projectId, package_id: pkg.package_id, head_revision: '0', write_version: 1 }],
        })),
        target,
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(
      lockContinuityProject(
        makeClient(async () => ({
          rows: [{ tenant_id: target.tenantId, project_id: target.projectId, package_id: pkg.package_id, head_revision: null, write_version: 1 }],
        })),
        target,
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(
      lockContinuityProject(
        makeClient(async () => ({
          rows: [{ tenant_id: target.tenantId, project_id: target.projectId, package_id: pkg.package_id, head_revision: 0, write_version: 1 }],
        })),
        target,
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(
      lockContinuityProject(
        makeClient(async () => {
          throw new Proxy({}, { getPrototypeOf() { throw new Error('secret'); } });
        }),
        target,
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(
      lockContinuityProject(
        makeClient(async () => ({
          rows: [{ tenant_id: target.tenantId, project_id: target.projectId, package_id: pkg.package_id, head_revision: '1', write_version: 1 }],
        })),
        target,
      ),
    ).resolves.toBeUndefined();
  });

  it('guards readContinuitySource snapshot cardinality, snapshot binding, missing episode, and predecessor resolver', async () => {
    const validHeader = {
      tenant_id: target.tenantId,
      project_id: target.projectId,
      package_id: pkg.package_id,
      head_revision: pkg.revision.number,
      write_version: 1,
    };
    // Snapshot cardinality !== 1
    await expect(
      readContinuitySource(
        makeClient(async sql => (sql.includes('projects') ? { rows: [validHeader] } : { rows: [] })),
        { scope, target, episodeId: ep1 },
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    // Snapshot binding mismatch (wrong package_id)
    const wrongPkg = { ...pkgWithEpisodes, package_id: f.id('other-pkg') };
    await expect(
      readContinuitySource(
        makeClient(async sql => (sql.includes('projects') ? { rows: [validHeader] } : { rows: [{ package: wrongPkg }] })),
        { scope, target, episodeId: ep1 },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // Missing episodeId
    await expect(
      readContinuitySource(
        makeClient(async sql => (sql.includes('projects') ? { rows: [validHeader] } : { rows: [{ package: pkgWithEpisodes }] })),
        { scope, target, episodeId: f.id('missing-ep') },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Episode 2 without resolver -> INCOMPLETE
    await expect(
      readContinuitySource(
        makeClient(async sql => (sql.includes('projects') ? { rows: [validHeader] } : { rows: [{ package: pkgWithEpisodes }] })),
        { scope, target, episodeId: ep2 },
      ),
    ).rejects.toMatchObject({ code: 'INCOMPLETE' });

    // Episode 2 with resolver returning null -> INCOMPLETE
    await expect(
      readContinuitySource(
        makeClient(async sql => (sql.includes('projects') ? { rows: [validHeader] } : { rows: [{ package: pkgWithEpisodes }] })),
        { scope, target, episodeId: ep2 },
        { previousFor: async () => null },
      ),
    ).rejects.toMatchObject({ code: 'INCOMPLETE' });

    // Episode 1 happy path
    const ok = await readContinuitySource(
      makeClient(async sql => (sql.includes('projects') ? { rows: [validHeader] } : { rows: [{ package: pkgWithEpisodes }] })),
      { scope, target, episodeId: ep1 },
      { lock: true },
    );
    expect(ok.source.episodeId).toBe(ep1);
    expect(ok.previous).toBeNull();
  });

  it('guards readContinuityNativeAdoption and resolveContinuityNativePredecessor missing/absent paths', async () => {
    const validHeader = {
      tenant_id: target.tenantId,
      project_id: target.projectId,
      package_id: pkg.package_id,
      head_revision: pkg.revision.number,
      write_version: 1,
    };

    // Missing native receipt/binding -> UNADOPTED_SNAPSHOT
    await expect(
      readContinuityNativeAdoption(
        makeClient(async () => ({ rows: [] })),
        { scope, target, changeId: f.id('chg-1') },
      ),
    ).rejects.toMatchObject({ code: 'UNADOPTED_SNAPSHOT' });

    // resolveContinuityNativePredecessor returns null when no continuity_snapshot exists for episode
    const resolvedNull = await resolveContinuityNativePredecessor(
      makeClient(async sql => (sql.includes('projects') ? { rows: [validHeader] } : { rows: [{ package: pkgWithEpisodes }] })),
      { scope, target, episodeId: ep1 },
    );
    expect(resolvedNull).toBeNull();
  });
});
