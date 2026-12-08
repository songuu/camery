import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  ApiError,
  ApiTransportBase,
  boundedLedgerNativeResponse,
  formalSelection,
  id,
  outlineInput,
  sameOutlineEntries,
  workbenchQuery,
} from '../src/api/core.js';
import { ApiClient } from '../src/api.js';

const TOKEN = 'cmry_' + 'A'.repeat(43);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Web API core helpers and split transport behavior', () => {
  it('validates IDs, builds workbench queries, checks formal selections, and bounds JSON payloads', () => {
    expect(id('proj-1')).toBe('proj-1');
    expect(() => id('../bad')).toThrow(ApiError);

    expect(workbenchQuery({ a: 'x', b: undefined, c: 3 })).toBe('?a=x&c=3');
    expect(workbenchQuery({ a: undefined })).toBe('');

    expect(outlineInput(z.strictObject({ k: z.string() }), { k: 'ok' })).toEqual({ k: 'ok' });
    expect(() => outlineInput(z.strictObject({ k: z.string() }), { k: 123 })).toThrow(ApiError);

    expect(
      formalSelection(
        { revision: 2, limit: 2, collection: 'outline_episode_plans', planId: 'plan-1' },
        2,
        [{ ref: { collection: 'outline_episode_plans', id: 'ep-1', version: 1 }, plan: { id: 'plan-1', version: 1 } }],
      ),
    ).toBe(true);
    expect(
      formalSelection(
        { revision: 3 },
        2,
        [{ ref: { collection: 'outline_episode_plans', id: 'ep-1', version: 1 }, plan: { id: 'plan-1', version: 1 } }],
      ),
    ).toBe(false);

    expect(sameOutlineEntries([{ id: 'b' }, { id: 'a' }], [{ id: 'a' }, { id: 'b' }], x => x.id)).toBe(true);
    expect(sameOutlineEntries([{ id: 'a' }], [{ id: 'b' }], x => x.id)).toBe(false);

    const bounded = boundedLedgerNativeResponse(z.strictObject({ ok: z.boolean() }));
    expect(bounded.parse({ ok: true })).toEqual({ ok: true });
    expect(bounded.safeParse(undefined).success).toBe(false);
  });

  it('handles credential validation, auth routes, error status codes, and workbench conflict codes', async () => {
    expect(() => new ApiTransportBase('invalid-token')).toThrow(ApiError);

    const transport = vi.fn<typeof fetch>();
    const api = new ApiClient(TOKEN, transport);

    transport.mockResolvedValueOnce(
      jsonResponse({ tenantId: 't1', userId: 'u1', grants: [{ projectId: 'p1', role: 'reviewer' }] }),
    );
    const me = await api.me();
    expect(me.userId).toBe('u1');

    transport.mockResolvedValueOnce(jsonResponse({ projectId: 'p1', permissions: ['project:read'] }));
    const acc = await api.access('p1');
    expect(acc.permissions).toEqual(['project:read']);

    transport.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.signOut()).resolves.toBeUndefined();

    // Non-ok status mapping
    transport.mockResolvedValueOnce(new Response('{}', { status: 403 }));
    await expect(api.me()).rejects.toMatchObject({ code: 'FORBIDDEN' });

    transport.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    await expect(api.me()).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    // Network/Abort/Timeout error mapping
    transport.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await expect(api.me()).rejects.toMatchObject({ code: 'CANCELLED' });

    transport.mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    await expect(api.me()).rejects.toMatchObject({ code: 'TIMEOUT' });

    transport.mockRejectedValueOnce(new Error('offline'));
    await expect(api.me()).rejects.toMatchObject({ code: 'NETWORK_FAILED' });

    // Bad JSON / schema mismatch -> BAD_RESPONSE
    transport.mockResolvedValueOnce(new Response('not-json', { status: 200 }));
    await expect(api.me()).rejects.toMatchObject({ code: 'BAD_RESPONSE' });

    transport.mockResolvedValueOnce(jsonResponse({ wrong: true }, 200));
    await expect(api.me()).rejects.toMatchObject({ code: 'BAD_RESPONSE' });

    // Workbench-specific 409 code passthrough (trendDataCapabilities uses workbench=true)
    transport.mockResolvedValueOnce(jsonResponse({ code: 'SNAPSHOT_STALE', requestId: 'req-1' }, 409));
    await expect(api.trendDataCapabilities('p1')).rejects.toMatchObject({ code: 'SNAPSHOT_STALE' });
  });
});
