import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { WorkbenchTab } from './messages.js';
import {
  buildQuickJumpEntries,
  filterQuickJumpEntries,
  findNavMeta,
  isNavDisabled,
  NAV_STAGES,
  type QuickJumpEntry,
} from './navigation.js';
import { NavIcon } from './NavIcon.js';
import './tokens.css';
import './studio-shell.css';

export interface StudioShellProject {
  readonly id: string;
  readonly canImport: boolean;
}

export interface StudioShellProps {
  readonly tab: WorkbenchTab;
  readonly connected: boolean;
  readonly projectId: string;
  readonly projects: readonly StudioShellProject[];
  readonly roleLabel?: string | null;
  readonly sourceCount?: number | null;
  readonly busy?: boolean;
  readonly pendingCount: number;
  readonly pendingBanners?: ReactNode;
  readonly recoveryContent: ReactNode;
  readonly onSelectTab: (tab: WorkbenchTab, subTab?: string) => void;
  readonly onSelectProject: (projectId: string) => void;
  readonly onDisconnect: () => void;
  readonly children: ReactNode;
}

export function StudioShell({
  tab,
  connected,
  projectId,
  projects,
  roleLabel,
  sourceCount,
  busy = false,
  pendingCount,
  pendingBanners,
  recoveryContent,
  onSelectTab,
  onSelectProject,
  onDisconnect,
  children,
}: StudioShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const hasProject = Boolean(projectId);
  const activeMeta = findNavMeta(tab);
  const allQuickEntries = useMemo(() => buildQuickJumpEntries(), []);
  const filteredEntries = useMemo(
    () => filterQuickJumpEntries(allQuickEntries, query, connected, hasProject),
    [allQuickEntries, query, connected, hasProject],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => {
          const next = !open;
          if (next) {
            setQuery('');
            setSelectedIndex(0);
          }
          return next;
        });
      } else if (event.key === 'Escape') {
        setPaletteOpen(false);
        setRecoveryOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (paletteOpen) {
      searchInputRef.current?.focus();
    }
  }, [paletteOpen]);

  useEffect(() => {
    document.title = `Camery Studio · ${activeMeta.item.label}`;
  }, [activeMeta.item.label]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0 });
    }
    const stage = document.getElementById('studio-workspace-stage');
    if (stage) {
      stage.scrollTop = 0;
    }
  }, [tab]);

  function openPalette() {
    setQuery('');
    setSelectedIndex(0);
    setPaletteOpen(true);
  }

  function chooseTab(nextTab: WorkbenchTab, subTab?: string) {
    setMobileOpen(false);
    setPaletteOpen(false);
    onSelectTab(nextTab, subTab);
  }

  function chooseQuickEntry(entry: QuickJumpEntry) {
    if (isNavDisabled(entry.requires, connected, hasProject)) return;
    chooseTab(entry.tab, entry.subTab);
  }

  function jumpToConnect() {
    chooseTab('sources');
    window.setTimeout(() => {
      document.getElementById('workspace-credential')?.focus();
    }, 40);
  }

  return (
    <div className={`studio-shell${collapsed ? ' is-collapsed' : ''}${mobileOpen ? ' is-mobile-open' : ''}`}>
      <a className="studio-skip-link" href="#studio-workspace-stage">
        跳至主工作区
      </a>
      {mobileOpen && (
        <button
          type="button"
          className="studio-backdrop"
          aria-label="关闭导航抽屉"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className="studio-rail" aria-label="Camery 工作台侧栏">
        <div className="studio-rail-top">
          <button
            type="button"
            className="studio-brand"
            title="Camery Studio"
            onClick={() => chooseTab(connected && hasProject ? 'project-guide' : 'sources')}
          >
            <span className="studio-brand-mark" aria-hidden="true">
              c<span>·</span>
            </span>
            <span className="studio-brand-copy">
              <strong>camery</strong>
              <small>让故事，继续发生</small>
            </span>
          </button>

          <button
            type="button"
            className="studio-rail-close-mobile"
            aria-label="收起导航菜单"
            onClick={() => setMobileOpen(false)}
          >
            ×
          </button>
        </div>

        <div className="studio-project-box">
          <div className="studio-project-label-row">
            <label htmlFor="studio-project-select">当前项目</label>
            {connected && roleLabel && (
              <span className="studio-role-chip" aria-hidden="true">
                {roleLabel}
              </span>
            )}
          </div>
          <select
            id="studio-project-select"
            value={connected ? projectId : ''}
            disabled={!connected || busy || !projects.length}
            onChange={(event) => onSelectProject(event.target.value)}
          >
            {!projects.length && (
              <option value="">{connected ? '暂无可访问项目' : '连接后选择项目'}</option>
            )}
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.id}
              </option>
            ))}
          </select>
        </div>

        <nav className="studio-nav" aria-label="工作台">
          {NAV_STAGES.map((stage) => (
            <div key={stage.id} className="studio-nav-group">
              <div className="studio-nav-heading" aria-hidden="true">
                <span className="studio-nav-numeral">{stage.numeral}</span>
                <span className="studio-nav-stage-label">{stage.label}</span>
              </div>
              <div className="studio-nav-items">
                {stage.items.map((item) => {
                  const active = tab === item.id;
                  const disabled = isNavDisabled(item.requires, connected, hasProject);
                  const countBadge =
                    item.id === 'sources' && typeof sourceCount === 'number' ? sourceCount : null;
                  const offlineReady = !connected && item.requires === 'none' && item.id !== 'sources';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`studio-nav-item${active ? ' is-active' : ''}`}
                      disabled={disabled}
                      aria-pressed={active}
                      title={`${item.label} · ${item.shortHint}`}
                      onClick={() => chooseTab(item.id)}
                    >
                      <NavIcon name={item.icon} className="studio-nav-icon" />
                      <span className="studio-nav-label">{item.label}</span>
                      {offlineReady && (
                        <span className="studio-nav-offline-tag" aria-hidden="true">
                          离线
                        </span>
                      )}
                      {countBadge !== null && (
                        <span className="studio-nav-count" aria-hidden="true">
                          {countBadge}
                        </span>
                      )}
                      {active && <span className="studio-nav-dot" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="studio-rail-footer">
          <div className="studio-connection-row">
            <span className={`studio-status-dot${connected ? ' is-connected' : ''}`} aria-hidden="true" />
            <span className="studio-connection-text">
              {connected ? '工作区已连接' : '等待连接工作区'}
            </span>
          </div>
          <div className="studio-footer-actions">
            {connected && (
              <button
                type="button"
                className="studio-footer-action"
                title="断开工作区"
                onClick={onDisconnect}
              >
                <svg width="13" height="13" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M7 3H4a1.5 1.5 0 0 0-1.5 1.5v9A1.5 1.5 0 0 0 4 15h3M11.5 12.5 15 9l-3.5-3.5M15 9H7" />
                </svg>
                <span className="studio-footer-action-label">断开工作区</span>
              </button>
            )}
            <button
              type="button"
              className={`studio-footer-action${pendingCount > 0 ? ' is-alert' : ''}`}
              title="打开本地恢复中心"
              onClick={() => setRecoveryOpen(true)}
            >
              <svg width="13" height="13" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3.5 9a5.5 5.5 0 1 0 1.4-3.7L3 7.2M3 3.5v3.7h3.7" />
              </svg>
              <span className="studio-footer-action-label">本地恢复</span>
              {pendingCount > 0 && (
                <span className="studio-pill-count" aria-hidden="true">
                  {pendingCount}
                </span>
              )}
            </button>
          </div>
          <small className="studio-footer-motto">原文保留，创作由你决定。</small>
        </div>
      </aside>

      <div className="studio-body">
        <header className="studio-topbar">
          <div className="studio-topbar-left">
            <button
              type="button"
              className="studio-icon-btn studio-mobile-trigger"
              aria-label="打开工作台导航"
              onClick={() => setMobileOpen(true)}
            >
              <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M2.5 5h13M2.5 9h13M2.5 13h13" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              className="studio-icon-btn studio-collapse-trigger"
              aria-label={collapsed ? '展开左侧导航' : '折叠左侧导航'}
              title={collapsed ? '展开左侧导航' : '折叠左侧导航'}
              onClick={() => setCollapsed((value) => !value)}
            >
              <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.45" aria-hidden="true">
                <rect x="2.5" y="3" width="13" height="12" rx="1.5" />
                <path d="M6.8 3v12" />
              </svg>
            </button>

            <div className="studio-breadcrumb" aria-label="当前工作台位置">
              <span className="studio-breadcrumb-stage">
                {activeMeta.stage.numeral} {activeMeta.stage.label}
              </span>
              <span className="studio-breadcrumb-sep" aria-hidden="true">
                /
              </span>
              <strong className="studio-breadcrumb-current">{activeMeta.item.label}</strong>
              <span className="studio-breadcrumb-hint">{activeMeta.item.shortHint}</span>
            </div>
          </div>

          <div className="studio-topbar-right">
            {!connected && tab !== 'sources' && (
              <button
                type="button"
                className="studio-connect-cta"
                onClick={jumpToConnect}
              >
                前往连接
              </button>
            )}

            {connected && hasProject && (
              <span className="studio-context-pill" title={`当前项目：${projectId}`}>
                <span className="studio-context-dot" aria-hidden="true" />
                <span>{projectId}</span>
                {roleLabel && <small>{roleLabel}</small>}
              </span>
            )}

            <button
              type="button"
              className="studio-jump-trigger"
              onClick={openPalette}
              title="按名称或关键词快速切换工作台 (Ctrl+K)"
            >
              <svg width="13" height="13" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <circle cx="8" cy="8" r="5" />
                <path d="m11.8 11.8 3.6 3.6" strokeLinecap="round" />
              </svg>
              <span>切换工作台</span>
              <kbd aria-hidden="true">Ctrl K</kbd>
            </button>

            <button
              type="button"
              className={`studio-recovery-trigger${pendingCount > 0 ? ' has-pending' : ''}`}
              onClick={() => setRecoveryOpen(true)}
            >
              <span>{pendingCount > 0 ? '待确认命令' : '恢复工具'}</span>
              {pendingCount > 0 && (
                <span className="studio-pill-count" aria-hidden="true">
                  {pendingCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {pendingBanners && (
          <div className="studio-pending-strip" aria-label="待处理原命令提示">
            {pendingBanners}
          </div>
        )}

        <main id="studio-workspace-stage" className="studio-stage" tabIndex={-1}>
          {children}
        </main>
      </div>

      {paletteOpen && (
        <div
          className="studio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="快速切换工作台"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPaletteOpen(false);
          }}
        >
          <div className="studio-palette">
            <div className="studio-palette-input-row">
              <svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <circle cx="8" cy="8" r="5" />
                <path d="m11.8 11.8 3.6 3.6" strokeLinecap="round" />
              </svg>
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                placeholder="输入工作台或子模块，如：分镜、时间线、四账、预算、试镜…"
                aria-label="筛选工作台"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setSelectedIndex(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setSelectedIndex((index) =>
                      filteredEntries.length ? (index + 1) % filteredEntries.length : 0,
                    );
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setSelectedIndex((index) =>
                      filteredEntries.length
                        ? (index - 1 + filteredEntries.length) % filteredEntries.length
                        : 0,
                    );
                  } else if (event.key === 'Enter') {
                    const picked = filteredEntries[selectedIndex];
                    if (picked) {
                      event.preventDefault();
                      chooseQuickEntry(picked);
                    }
                  }
                }}
              />
              <button
                type="button"
                className="studio-modal-close"
                aria-label="关闭快速切换"
                onClick={() => setPaletteOpen(false)}
              >
                ESC
              </button>
            </div>
            <div className="studio-palette-list" role="listbox" aria-label="匹配的工作台">
              {filteredEntries.length === 0 ? (
                <p className="studio-palette-empty">未找到匹配的工作台或子视图。</p>
              ) : (
                filteredEntries.map((entry, index) => {
                  const disabled = isNavDisabled(entry.requires, connected, hasProject);
                  const active = index === selectedIndex;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      role="option"
                      aria-selected={active}
                      disabled={disabled}
                      className={`studio-palette-item${active ? ' is-selected' : ''}${entry.subTab ? ' is-sub' : ''}`}
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={() => chooseQuickEntry(entry)}
                    >
                      <span className="studio-palette-meta">
                        <small>{entry.stageLabel}</small>
                        <strong>{entry.title}</strong>
                      </span>
                      <span className="studio-palette-desc">{entry.subtitle}</span>
                      {disabled && <span className="studio-palette-lock">需先连接项目</span>}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {recoveryOpen && (
        <div
          className="studio-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="本地恢复与待确认命令中心"
          onClick={(event) => {
            if (event.target === event.currentTarget) setRecoveryOpen(false);
          }}
        >
          <aside className="studio-recovery-drawer">
            <header className="studio-recovery-drawer-header">
              <div>
                <p className="studio-subnav-kicker">RECOVERY / LOCAL COMMANDS</p>
                <h2>本地恢复中心</h2>
              </div>
              <button
                type="button"
                className="studio-modal-close"
                aria-label="关闭本地恢复中心"
                onClick={() => setRecoveryOpen(false)}
              >
                关闭
              </button>
            </header>
            <div className="studio-recovery-drawer-body">{recoveryContent}</div>
          </aside>
        </div>
      )}
    </div>
  );
}
