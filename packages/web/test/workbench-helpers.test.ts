import { describe, expect, it } from 'vitest';
import type { BlockingLayout } from '@camery/ir/blocking-plan';
import type { RhythmReport, RhythmSpan } from '@camery/ir/rhythm-strip';
import {
  BlockingCoordinateError,
  blockingHandleKey,
  blockingInspectorDirty,
  blockingPoint,
  currentBlockingInspector,
  parseBlockingCoordinates,
  syncBlockingInspector,
} from '../src/blocking-editor-inspector.js';
import {
  rhythmExactTime,
  rhythmPixelAt,
  rhythmPixelLength,
  rhythmSpanAtSecond,
  rhythmViewport,
} from '../src/rhythm-strip-navigation.js';
import {
  captureNovelImportPlan,
  createNovelImportPlan,
  novelImportOwnerMatches,
  NovelImportPlanError,
} from '../src/novel-import-plan.js';

const sampleLayout: BlockingLayout = {
  floor: { widthM: 10, depthM: 8, measurement: 'user_declared' },
  axis: { from: { x: 2, y: 4 }, to: { x: 8, y: 4 } },
  performers: [{ character: { id: 'char-1', version: 1 }, position: { x: 5, y: 4 }, headingDegrees: 90 }],
  cameras: [{ id: 'cam-1', label: 'A机', position: { x: 1, y: 2 }, lookAt: { x: 5, y: 4 }, coverage: 'directional' }],
};

describe('blocking editor inspector', () => {
  it('resolves coordinates across axis, performer, camera, and aim handles and tracks dirty state', () => {
    expect(blockingPoint({ kind: 'axis_from' }, null)).toBeUndefined();
    expect(blockingPoint({ kind: 'axis_from' }, sampleLayout)).toEqual({ x: 2, y: 4 });
    expect(blockingPoint({ kind: 'axis_to' }, sampleLayout)).toEqual({ x: 8, y: 4 });
    expect(blockingPoint({ kind: 'performer', id: 'char-1' }, sampleLayout)).toEqual({ x: 5, y: 4 });
    expect(blockingPoint({ kind: 'camera', id: 'cam-1' }, sampleLayout)).toEqual({ x: 1, y: 2 });
    expect(blockingPoint({ kind: 'aim', id: 'cam-1' }, sampleLayout)).toEqual({ x: 5, y: 4 });
    expect(blockingHandleKey({ kind: 'axis_from' })).toBe('["axis_from",null]');
    expect(blockingHandleKey({ kind: 'camera', id: 'cam-1' })).toBe('["camera","cam-1"]');

    const draft = currentBlockingInspector({ kind: 'camera', id: 'cam-1' }, sampleLayout)!;
    expect(blockingInspectorDirty(null)).toBe(false);
    expect(blockingInspectorDirty(draft)).toBe(false);
    expect(blockingInspectorDirty({ ...draft, x: '3.5' })).toBe(true);

    const movedLayout: BlockingLayout = {
      ...sampleLayout,
      cameras: [{ ...sampleLayout.cameras[0]!, position: { x: 3, y: 2 } }],
    };
    expect(syncBlockingInspector(draft, movedLayout)?.base).toEqual({ x: 3, y: 2 });
    const dirtyDraft = { ...draft, x: '4.2' };
    expect(syncBlockingInspector(dirtyDraft, movedLayout)).toBe(dirtyDraft);
  });

  it('validates parsed coordinates against numeric format and declared floor bounds', () => {
    const draft = currentBlockingInspector({ kind: 'camera', id: 'cam-1' }, sampleLayout)!;
    expect(parseBlockingCoordinates({ ...draft, x: '9.5', y: '7.25' }, sampleLayout)).toEqual({ x: 9.5, y: 7.25 });
    expect(() => parseBlockingCoordinates(draft, null)).toThrow(BlockingCoordinateError);
    expect(() => parseBlockingCoordinates({ ...draft, x: 'abc' }, sampleLayout)).toThrow(expect.objectContaining({ code: 'incomplete' }));
    expect(() => parseBlockingCoordinates({ ...draft, x: '11' }, sampleLayout)).toThrow(expect.objectContaining({ code: 'outside_floor' }));
    expect(() => parseBlockingCoordinates({ ...draft, y: '-0.1' }, sampleLayout)).toThrow(expect.objectContaining({ code: 'outside_floor' }));
  });
});

describe('rhythm strip navigation', () => {
  const spans = [
    { order: 0, start: { numerator: '0', denominator: '1' }, end: { numerator: '5', denominator: '2' } },
    { order: 1, start: { numerator: '5', denominator: '2' }, end: { numerator: '10', denominator: '1' } },
  ] as unknown as RhythmSpan[];

  it('computes exact rational viewports, pixel offsets, and binary-searched spans', () => {
    expect(rhythmViewport([])).toBeNull();
    const vp = rhythmViewport(spans)!;
    expect(rhythmPixelLength(vp, rhythmExactTime({ numerator: '5', denominator: '2' }))).toBe(250);
    expect(rhythmPixelAt(vp, rhythmExactTime({ numerator: '5', denominator: '2' }))).toBe(250);
    expect(rhythmPixelAt(vp, rhythmExactTime({ numerator: '11', denominator: '1' }))).toBeNull();

    const report = { spans } as unknown as RhythmReport;
    expect(rhythmSpanAtSecond(report, -1)).toBeNull();
    expect(rhythmSpanAtSecond(report, 10.5)).toBeNull();
    expect(rhythmSpanAtSecond(report, 0)?.order).toBe(0);
    expect(rhythmSpanAtSecond(report, 2.5)?.order).toBe(1);
    expect(rhythmSpanAtSecond(report, 10)?.order).toBe(1);
  });
});

describe('novel import resume plan', () => {
  const owner = { tenantId: 'tenant-1', projectKey: 'proj-1', subjectId: 'user-1' };

  it('creates, captures, freezes, and verifies owner matching for novel resume plans', () => {
    const plan = createNovelImportPlan(owner, {
      format: 'novel',
      title: '测试小说',
      digest: 'a'.repeat(64),
      bytes: new Uint8Array([1, 2, 3]),
      novelText: '第一章 开始\n正文内容',
    } as never);
    expect(plan.mode).toBe('new_source');
    expect(plan.documentId).toBe(`source-novel-${'a'.repeat(64)}`);
    expect(Object.isFrozen(plan)).toBe(true);
    expect(novelImportOwnerMatches(plan, owner)).toBe(true);
    expect(novelImportOwnerMatches(plan, { ...owner, subjectId: 'other' })).toBe(false);

    expect(captureNovelImportPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    expect(() => captureNovelImportPlan({ ...plan, file: { ...plan.file, title: 'bad\x07title' } })).toThrow(NovelImportPlanError);
    expect(() => createNovelImportPlan(owner, { format: 'fountain', novelText: null } as never)).toThrow(expect.objectContaining({ code: 'FILE_MISMATCH' }));
  });
});
