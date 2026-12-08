import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from '../src/api.js';
import { id, sameOutlineEntries, workbenchQuery } from '../src/api/core.js';
import { messageFor } from '../src/app/messages.js';
import { PendingRecoveryBanner } from '../src/app/PendingRecoveryBanner.js';
import { NovelImportPlanError } from '../src/novel-import-plan.js';
import { UploadError } from '../src/uploads.js';

describe('app shell helpers and recovery banner', () => {
  it('maps API, upload, novel import plan, and unknown errors to user-facing Chinese messages', () => {
    expect(messageFor(new ApiError('UNAUTHENTICATED'))).toContain('连接已失效');
    expect(messageFor(new ApiError('FORBIDDEN'))).toContain('没有此操作的项目权限');
    expect(messageFor(new UploadError('INVALID_ENCODING'))).toContain('UTF-8');
    expect(messageFor(new NovelImportPlanError('FILE_MISMATCH'))).toContain('所选文件');
    expect(messageFor(new NovelImportPlanError('OWNER_MISMATCH'))).toContain('租户、项目或用户');
    expect(messageFor(new Error('unexpected internal detail'))).toBe('操作未完成，请重试。');
    expect(messageFor('opaque')).toBe('操作未完成，请重试。');
  });

  it('renders inline and shell pending recovery banners safely without exposing raw HTML', () => {
    const inlineHtml = renderToStaticMarkup(
      <PendingRecoveryBanner
        variant="inline"
        title="待处理原操作"
        summary="原项目 prj-1 · 用户 u-1"
        detail="仅保留在内存中。"
        exportLabel="导出原命令"
        onExport={vi.fn()}
        dismissLabel="移除本地记录"
        onDismiss={vi.fn()}
      />,
    );
    expect(inlineHtml).toContain('role="status"');
    expect(inlineHtml).toContain('待处理原操作');
    expect(inlineHtml).toContain('导出原命令');
    expect(inlineHtml).not.toContain('crew-answer-recovery');

    const shellHtml = renderToStaticMarkup(
      <PendingRecoveryBanner
        variant="shell"
        title="原任务待确认"
        summary="原项目 prj-1"
        detail="关闭前请导出。"
        error="导出未完成"
        payload={{ label: '完整冻结命令', value: { raw: '<script>x()</script>' } }}
        exportLabel="导出完整原命令"
        onExport={vi.fn()}
        restore={{ label: '回原身份恢复', disabled: true, onRestore: vi.fn() }}
        dismissLabel="明确移除"
        onDismiss={vi.fn()}
      />,
    );
    expect(shellHtml).toContain('crew-answer-recovery crew-answer-shell');
    expect(shellHtml).toContain('role="alert"');
    expect(shellHtml).toContain('disabled=""');
    expect(shellHtml).toContain('&lt;script&gt;x()&lt;/script&gt;');
    expect(shellHtml).not.toContain('<script>x()');
  });

  it('validates api/core helpers and preserves composed ApiClient domain methods', () => {
    expect(id('proj.1_a:b-c')).toBe('proj.1_a%3Ab-c');
    expect(() => id('../bad')).toThrow(ApiError);
    expect(workbenchQuery({ limit: 20, cursor: undefined, collection: 'shots' })).toBe('?limit=20&collection=shots');
    expect(workbenchQuery({ cursor: undefined })).toBe('');
    expect(sameOutlineEntries([{ k: 'b' }, { k: 'a' }], [{ k: 'a' }, { k: 'b' }], item => item.k)).toBe(true);
    expect(sameOutlineEntries([{ k: 'a' }], [{ k: 'b' }], item => item.k)).toBe(false);

    const client = new ApiClient(`cmry_${'a'.repeat(43)}`, vi.fn());
    expect(typeof client.me).toBe('function');
    expect(typeof client.readGenerationCandidates).toBe('function');
    expect(typeof client.editorialCapabilities).toBe('function');
    expect(typeof client.trendDataCapabilities).toBe('function');
    expect(typeof client.formalScriptCapabilities).toBe('function');
    expect(typeof client.bibleCapabilities).toBe('function');
    expect(typeof client.readStoryboardWorkbench).toBe('function');
  });
});
