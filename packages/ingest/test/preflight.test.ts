import { describe, expect, it } from 'vitest';
import {
  createSourceImportPreview,
  createSourcePreflight,
  createSourcePreflightIssues,
  createSourceUnitDirectory,
  importNovel,
  searchSourceText,
} from '../src/index.js';
import type { ImportedDocument } from '../src/types.js';

function novelFixture() {
  const doc = importNovel('序章 引子\n主角出现。\n\n第一章 风起\n主角再次出现，风起云涌。😀\n\n第二章 落幕\n主角告别。');
  return {
    documentId: 'doc-1',
    title: '测试小说',
    kind: 'novel' as const,
    revision: 1,
    document: doc,
  };
}

function unknownUnitDoc(): ImportedDocument {
  const base = importNovel('第一章 测试\n正文内容');
  const unknownText = '第一章 测试\n正文内容';
  return {
    ...base,
    text: unknownText,
    warnings: ['NO_CHAPTER_MARKERS'],
    units: [
      { ordinal: 0, kind: 'chapter', title: '第一章 测试', speaker: null, start: 0, end: 6 },
      { ordinal: 1, kind: 'unknown', title: '未识别片段', speaker: '角色'.repeat(70), start: 6, end: unknownText.length },
    ],
  };
}

describe('source import preview and unit directory', () => {
  it('builds a bounded import preview without storing or altering text', () => {
    const { document } = novelFixture();
    const preview = createSourceImportPreview('测试小说', document);
    expect(preview.status).toBe('parsed_preview');
    expect(preview.stored).toBe(false);
    expect(preview.unitCount).toBe(document.units.length);
    expect(preview.counts.length).toBeGreaterThan(0);
    expect(preview.excerpt.start).toBe(0);

    const warnDoc = unknownUnitDoc();
    const emojiPreview = createSourceImportPreview('长标题测试', warnDoc);
    expect(emojiPreview.firstUnits[1]?.labelTruncated).toBe(true);
    const emojiDoc = importNovel(`第一章 测试\n${'x'.repeat(1999)}😀尾`);
    expect(createSourceImportPreview('表情截断', emojiDoc).excerpt.text.isWellFormed()).toBe(true);
  });

  it('lists heading and all units with pagination, conflict checks, and bounds validation', () => {
    const source = novelFixture();
    const headings = createSourceUnitDirectory(source, {
      expectedRevision: 1,
      expectedSourceDigest: source.document.sourceDigest,
    });
    expect(headings.filter).toBe('headings');
    expect(headings.items.length).toBeGreaterThan(0);
    expect(headings.nextAfterOrdinal).toBeNull();

    const all = createSourceUnitDirectory(source, {
      expectedRevision: 1,
      expectedSourceDigest: source.document.sourceDigest,
      filter: 'all',
    });
    expect(all.total).toBe(source.document.units.length);

    const paged = createSourceUnitDirectory(source, {
      expectedRevision: 1,
      expectedSourceDigest: source.document.sourceDigest,
      filter: 'all',
      afterOrdinal: 0,
    });
    expect(paged.items.every(item => item.ordinal > 0)).toBe(true);

    // >50 units pagination triggers nextAfterOrdinal
    const manyChapters = Array.from({ length: 55 }, (_, i) => `第${i + 1}章 节${i + 1}\n内容${i + 1}`).join('\n\n');
    const bigDoc = importNovel(manyChapters);
    const bigPage = createSourceUnitDirectory(
      { documentId: 'big', title: '多章', kind: 'novel', revision: 2, document: bigDoc },
      { expectedRevision: 2, expectedSourceDigest: bigDoc.sourceDigest, filter: 'headings' },
    );
    expect(bigPage.items).toHaveLength(50);
    expect(bigPage.nextAfterOrdinal).toBe(bigPage.items.at(-1)?.ordinal);

    expect(() => createSourceUnitDirectory(source, { expectedRevision: 2, expectedSourceDigest: source.document.sourceDigest })).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
    expect(() => createSourceUnitDirectory(source, { expectedRevision: 1, expectedSourceDigest: source.document.sourceDigest, afterOrdinal: 999 })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => createSourceUnitDirectory({ ...source, kind: 'script' }, { expectedRevision: 1, expectedSourceDigest: source.document.sourceDigest })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
  });
});

describe('source preflight, issue pagination, and literal text search', () => {
  it('computes preflight counts, issues, preview truncation, and next-action gating reasons', () => {
    const source = novelFixture();
    const fullQuery = {
      kind: 'novel' as const,
      expectedRevision: 1,
      expectedSourceDigest: source.document.sourceDigest,
      ordinalRanges: [{ startOrdinal: 0, endOrdinal: source.document.units.length }],
    };
    const enabled = createSourcePreflight(source, fullQuery, { bibleAvailable: true, canRunTasks: true });
    expect(enabled.nextActions[0]?.enabled).toBe(true);
    expect(enabled.nextActions[0]?.reasonCodes).toEqual([]);
    expect(enabled.counts.selectedUnits).toBe(source.document.units.length);

    const gated = createSourcePreflight(
      source,
      { ...fullQuery, ordinalRanges: [{ startOrdinal: 0, endOrdinal: 1 }] },
      { bibleAvailable: false, canRunTasks: false },
    );
    expect(gated.nextActions[0]?.enabled).toBe(false);
    expect(gated.nextActions[0]?.reasonCodes).toEqual(['MODULE_UNAVAILABLE', 'TASK_PERMISSION_REQUIRED', 'RANGE_NOT_SUPPORTED']);

    // Unknown units and document warnings
    const warnDoc = unknownUnitDoc();
    const warnSource = { documentId: 'doc-w', title: '警告', kind: 'novel' as const, revision: 1, document: warnDoc };
    const warnPreflight = createSourcePreflight(
      warnSource,
      { kind: 'novel', expectedRevision: 1, expectedSourceDigest: warnDoc.sourceDigest, ordinalRanges: [{ startOrdinal: 0, endOrdinal: 2 }] },
      { bibleAvailable: true, canRunTasks: true },
    );
    expect(warnPreflight.issueCount).toBe(2);
    expect(warnPreflight.issues.map(i => i.code)).toEqual(['NO_CHAPTER_MARKERS', 'UNKNOWN_UNIT']);
    expect(warnPreflight.preview.units[1]?.labelTruncated).toBe(true);

    // >20000 preview char truncation
    const longDoc = importNovel(`第一章 长\n${'甲'.repeat(21000)}\n\n第二章 尾\n结束`);
    const longPreflight = createSourcePreflight(
      { documentId: 'doc-l', title: '长文', kind: 'novel', revision: 1, document: longDoc },
      { kind: 'novel', expectedRevision: 1, expectedSourceDigest: longDoc.sourceDigest, ordinalRanges: [{ startOrdinal: 0, endOrdinal: longDoc.units.length }] },
      { bibleAvailable: true, canRunTasks: true },
    );
    expect(longPreflight.preview.truncated).toBe(true);

    // Reject invalid kind, revision conflict, out-of-range ordinals
    expect(() => createSourcePreflight(source, { ...fullQuery, kind: 'script' }, { bibleAvailable: true, canRunTasks: true })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => createSourcePreflight(source, { ...fullQuery, expectedRevision: 2 }, { bibleAvailable: true, canRunTasks: true })).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
    expect(() => createSourcePreflight(source, { ...fullQuery, ordinalRanges: [{ startOrdinal: 0, endOrdinal: 99 }] }, { bibleAvailable: true, canRunTasks: true })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => createSourcePreflight({ ...source, revision: 0 }, fullQuery, { bibleAvailable: true, canRunTasks: true })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
  });

  it('paginates complete preflight issues and rejects out-of-bounds afterIndex', () => {
    const warnDoc = unknownUnitDoc();
    const warnSource = { documentId: 'doc-w', title: '警告', kind: 'novel' as const, revision: 1, document: warnDoc };
    const baseQuery = {
      kind: 'novel' as const,
      expectedRevision: 1,
      expectedSourceDigest: warnDoc.sourceDigest,
      ordinalRanges: [{ startOrdinal: 0, endOrdinal: 2 }],
    };
    const page1 = createSourcePreflightIssues(warnSource, { ...baseQuery, limit: 1 });
    expect(page1.total).toBe(2);
    expect(page1.items).toHaveLength(1);
    expect(page1.nextAfterIndex).toBe(0);

    const page2 = createSourcePreflightIssues(warnSource, { ...baseQuery, afterIndex: 0, limit: 1 });
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0]?.index).toBe(1);
    expect(page2.nextAfterIndex).toBeNull();

    expect(() => createSourcePreflightIssues(warnSource, { ...baseQuery, afterIndex: 2 })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => createSourcePreflightIssues(warnSource, { invalid: true })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
  });

  it('searches overlapping literal matches across selected ranges with surrogate-safe excerpts and pagination', () => {
    const doc = importNovel(`第一章 匹配\n${'x'.repeat(70)}😀aaaa😀${'y'.repeat(70)}\n\n第二章 续\naa`);
    const source = { documentId: 'doc-s', title: '查找', kind: 'novel' as const, revision: 1, document: doc };
    const query = {
      kind: 'novel' as const,
      expectedRevision: 1,
      expectedSourceDigest: doc.sourceDigest,
      ordinalRanges: [{ startOrdinal: 0, endOrdinal: doc.units.length }],
      literal: 'aa',
    };
    const first = searchSourceText(source, { ...query, limit: 2 });
    expect(first.total).toBe(4); // 3 overlapping in 'aaaa' + 1 in 'aa'
    expect(first.items).toHaveLength(2);
    expect(first.nextAfterIndex).toBe(1);
    expect(first.items.every(item => item.excerpt.text.isWellFormed())).toBe(true);

    const second = searchSourceText(source, { ...query, afterIndex: 1, limit: 5 });
    expect(second.items).toHaveLength(2);
    expect(second.nextAfterIndex).toBeNull();

    expect(() => searchSourceText(source, { ...query, afterIndex: 4 })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => searchSourceText(source, { ...query, literal: '' })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
  });
});
