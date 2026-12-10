import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from '../src/api.js';
import { id, sameOutlineEntries, workbenchQuery } from '../src/api/core.js';
import { messageFor, type WorkbenchTab } from '../src/app/messages.js';
import {
  ANCHOR_SUBTABS,
  buildQuickJumpEntries,
  CREW_SUBTABS,
  DIRECTOR_SUBTABS,
  EDITORIAL_SUBTABS,
  filterQuickJumpEntries,
  findNavMeta,
  isNavDisabled,
  NAV_STAGES,
  TREND_REVIEW_SUBTABS,
  TRENDS_SUBTABS,
} from '../src/app/navigation.js';
import { PendingRecoveryBanner } from '../src/app/PendingRecoveryBanner.js';
import { StudioShell } from '../src/app/StudioShell.js';
import { SubTabBar } from '../src/app/SubTabBar.js';
import { ImportWorkbench } from '../src/ImportWorkbench.js';
import { NovelImportRecoveryPane } from '../src/NovelImportRecoveryPane.js';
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

  it('organizes all 15 workspaces into stages and filters quick jump entries accurately', () => {
    const ids = NAV_STAGES.flatMap((stage) => stage.items.map((item) => item.id));
    expect(ids).toHaveLength(15);
    expect(new Set(ids).size).toBe(15);
    expect(ids).toContain('director');
    expect(ids).toContain('anchors');

    expect(findNavMeta('director').stage.numeral).toBe('04');
    expect(findNavMeta('director').item.label).toBe('导演分镜与出片');
    expect(findNavMeta('unknown-tab' as WorkbenchTab).item.id).toBe('sources');

    expect(isNavDisabled('none', false, false)).toBe(false);
    expect(isNavDisabled('connected', false, false)).toBe(true);
    expect(isNavDisabled('connected', true, false)).toBe(false);
    expect(isNavDisabled('project', true, false)).toBe(true);
    expect(isNavDisabled('project', true, true)).toBe(false);

    const entries = buildQuickJumpEntries();
    const expectedSubCount =
      ANCHOR_SUBTABS.length +
      DIRECTOR_SUBTABS.length +
      CREW_SUBTABS.length +
      EDITORIAL_SUBTABS.length +
      TRENDS_SUBTABS.length +
      TREND_REVIEW_SUBTABS.length;
    expect(entries).toHaveLength(15 + expectedSubCount);

    const storyboardHits = filterQuickJumpEntries(entries, '分镜 三视图', true, true);
    expect(storyboardHits.some((entry) => entry.tab === 'director' && entry.subTab === 'storyboard')).toBe(true);

    const offlineSorted = filterQuickJumpEntries(entries, '', false, false);
    expect(isNavDisabled(offlineSorted[0]!.requires, false, false)).toBe(false);
    expect(offlineSorted[0]!.subTab).toBeUndefined();

    const onlineSorted = filterQuickJumpEntries(entries, '锚点', true, true);
    expect(onlineSorted[0]!.subTab).toBeUndefined();
    expect(onlineSorted.some((entry) => entry.subTab === 'local')).toBe(true);
    expect(filterQuickJumpEntries(entries, 'no-such-module-xyz', true, true)).toHaveLength(0);
  });

  it('renders StudioShell, SubTabBar, embedded ImportWorkbench, and collapsible recovery pane cleanly', () => {
    const offlineShell = renderToStaticMarkup(
      <StudioShell
        tab="sources"
        connected={false}
        projectId=""
        projects={[]}
        pendingCount={0}
        recoveryContent={<p>empty</p>}
        onSelectTab={vi.fn()}
        onSelectProject={vi.fn()}
        onDisconnect={vi.fn()}
      >
        <div>stage-body</div>
      </StudioShell>,
    );
    expect(offlineShell).toContain('aria-label="工作台"');
    expect(offlineShell).toContain('跳至主工作区');
    expect(offlineShell).toContain('<main id="studio-workspace-stage"');
    expect(offlineShell).toContain('连接后选择项目');
    expect(offlineShell).toContain('等待连接工作区');
    expect(offlineShell).toContain('导演分镜与出片');
    expect(offlineShell).toContain('离线');
    expect(offlineShell).not.toContain('前往连接');
    expect(offlineShell).not.toContain('断开工作区');

    const offlineAnchorsShell = renderToStaticMarkup(
      <StudioShell
        tab="anchors"
        connected={false}
        projectId=""
        projects={[]}
        pendingCount={0}
        recoveryContent={<p>empty</p>}
        onSelectTab={vi.fn()}
        onSelectProject={vi.fn()}
        onDisconnect={vi.fn()}
      >
        <div>anchors-offline</div>
      </StudioShell>,
    );
    expect(offlineAnchorsShell).toContain('前往连接');

    const onlineShell = renderToStaticMarkup(
      <StudioShell
        tab="director"
        connected
        projectId="demo-short-drama"
        projects={[{ id: 'demo-short-drama', canImport: true }]}
        roleLabel="可编辑"
        sourceCount={3}
        pendingCount={2}
        pendingBanners={<p>banner-active</p>}
        recoveryContent={<p>drawer-body</p>}
        onSelectTab={vi.fn()}
        onSelectProject={vi.fn()}
        onDisconnect={vi.fn()}
      >
        <div>director-body</div>
      </StudioShell>,
    );
    expect(onlineShell).toContain('demo-short-drama');
    expect(onlineShell).toContain('可编辑');
    expect(onlineShell).toContain('断开工作区');
    expect(onlineShell).toContain('待确认命令');
    expect(onlineShell).toContain('banner-active');
    expect(onlineShell).toContain('04 锚点与导演分镜');

    const subBar = renderToStaticMarkup(
      <SubTabBar
        label="锚点工作台子视图"
        kicker="04 / ANCHORS"
        title="锚点工作台"
        options={ANCHOR_SUBTABS}
        value="local"
        connected={false}
        onChange={vi.fn()}
      />,
    );
    expect(subBar).toContain('需连接');
    expect(subBar).toContain('本地锚点草案');

    const embeddedSources = renderToStaticMarkup(
      <ImportWorkbench
        embedded
        connected
        projectId="demo-short-drama"
        projects={[{ id: 'demo-short-drama', canImport: true }]}
        sources={{ items: [], nextCursor: null }}
        page={null}
        format="novel"
        busy={null}
        progress={null}
        error={null}
        message={null}
        canImport
        onQuickNavigate={vi.fn()}
        onConnect={vi.fn()}
        onDisconnect={vi.fn()}
        onProject={vi.fn()}
        onFormat={vi.fn()}
        onFile={vi.fn()}
        onOpen={vi.fn()}
        onRead={vi.fn()}
        onPrevious={vi.fn()}
        onCheckpoint={vi.fn()}
        onMore={vi.fn()}
      />,
    );
    expect(embeddedSources).not.toContain('class="workspace-sidebar"');
    expect(embeddedSources).not.toContain('<main');
    expect(embeddedSources).not.toContain('class="breadcrumb"');
    expect(embeddedSources).toContain('class="source-shelf"');
    expect(embeddedSources).toContain('打开项目向导');

    const collapsedRecovery = renderToStaticMarkup(
      <NovelImportRecoveryPane
        owner={{ tenantId: 't1', projectKey: 'p1', subjectId: 'u1' }}
        plan={null}
        file={null}
        active
        blocked={false}
        canImport
        onResume={vi.fn()}
      />,
    );
    expect(collapsedRecovery).toContain('导入中断恢复');
    expect(collapsedRecovery).not.toContain('中断后，仍沿原目标继续。');
  });
});
