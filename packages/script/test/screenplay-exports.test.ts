import {describe,expect,it} from 'vitest';
import {createScreenplayLineBook} from '../src/screenplay/line-book.js';
import {estimateScreenplayTiming} from '../src/screenplay/timing.js';
import {screenplayLineBookEntries} from '../src/screenplay/line-book-order.js';
import {renderScreenplayLineBookText} from '../src/screenplay/line-book-text.js';
import {renderScreenplayLineBookCsv} from '../src/screenplay/line-book-csv.js';
import {renderScreenplayScriptText} from '../src/screenplay/script-text.js';
import {ScreenplayError} from '../src/screenplay/contracts.js';
import {screenplayFixture} from './screenplay-support.js';

const H='a'.repeat(64);
const H2='b'.repeat(64);

describe('screenplay readable exports (line-book order/text/csv & script text)',()=>{
  it('renders line-book text, CSV (neutralizing formula cells), and full script text',()=>{
    const f=screenplayFixture();
    const beat=f.draft.scenes[0]!.beats.find(b=>b.kind==='dialogue')!;
    beat.lines[0]!.text='=HYPERLINK("http://x","click")';
    beat.lines[0]!.delivery='\t带制表符与"引号"的演绎';
    const book=createScreenplayLineBook(f.context,f.draft);
    const timing=estimateScreenplayTiming(f.context,f.draft);

    const ordered=screenplayLineBookEntries(book,'test');
    expect(ordered).toHaveLength(book.lineCount);

    const text=renderScreenplayLineBookText(book);
    expect(text).toContain(`台词本：${book.title}`);
    expect(text).toContain('=HYPERLINK("http://x","click")');

    const csv=renderScreenplayLineBookCsv({
      lineBook:book,
      timing,
      source:{projectKey:'proj-1',candidateId:'cand-1',variant:'candidate',outputDigest:H,reportDigest:H2},
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"\'=HYPERLINK(""http://x"",""click"")"');
    expect(csv).toContain('"\'\t带制表符与""引号""的演绎"');
    expect(csv).toContain('"source"');
    expect(csv).toContain('"line"');

    const scriptText=renderScreenplayScriptText({draft:f.draft,timing,lineBook:book});
    expect(scriptText).toContain(`剧本：${f.draft.title}`);
    expect(scriptText).toContain('【场景 1】');
    expect(scriptText).toContain('开场钩子原记录：');
    expect(scriptText).toContain('集末卡点原记录：');
    expect(scriptText).toContain('首集模块对应原记录：');
  });

  it('keeps source row on zero-dialogue CSV and handles null hooks / location in script text',()=>{
    const f=screenplayFixture();
    f.draft.scenes[0]!.beats=f.draft.scenes[0]!.beats.filter(b=>b.kind==='action');
    f.draft.scenes[0]!.characterIds=[];
    f.draft.scenes[0]!.beats[0]!.outlineBeatIds=[];
    f.draft.openingHook=null;
    f.draft.closingHook=null;
    f.draft.modules=[];
    const book=createScreenplayLineBook(f.context,f.draft);
    const timing=estimateScreenplayTiming(f.context,f.draft);
    f.draft.scenes[0]!.beats[0]!.origin={kind:'adapted',reason:null,citations:[]};

    const csv=renderScreenplayLineBookCsv({
      lineBook:book,
      timing,
      source:{projectKey:'proj-1',candidateId:'cand-1',variant:'reviewed',outputDigest:H,reportDigest:H2},
    });
    const rows=csv.trim().split('\r\n');
    expect(rows).toHaveLength(2); // header + source row

    const scriptText=renderScreenplayScriptText({draft:f.draft,timing,lineBook:book});
    expect(scriptText).toContain('null · 原稿未记录');
    expect(scriptText).toContain('参与角色引用：未记录');
  });

  it('rejects structural mismatches in lineBookEntries, CSV, and script text',()=>{
    const f=screenplayFixture();
    const book=createScreenplayLineBook(f.context,f.draft);
    const timing=estimateScreenplayTiming(f.context,f.draft);

    // screenplayLineBookEntries errors
    expect(()=>screenplayLineBookEntries({...book,lineCount:book.lineCount+1},'test')).toThrowError(ScreenplayError);
    expect(()=>screenplayLineBookEntries({...book,speakers:[...book.speakers,book.speakers[0]!]},'test')).toThrowError(ScreenplayError);
    const badLip=structuredClone(book);badLip.speakers[0]!.lines[0]!.lipSync='never';
    expect(()=>screenplayLineBookEntries(badLip,'test')).toThrowError(ScreenplayError);
    const badOrder=structuredClone(book);badOrder.order=['missing-line-id'];
    expect(()=>screenplayLineBookEntries(badOrder,'test')).toThrowError(ScreenplayError);

    // CSV errors: mismatched episode, inverted duration range, duplicate scene/beat, line mismatch
    const src={projectKey:'proj-1',candidateId:'cand-1',variant:'candidate' as const,outputDigest:H,reportDigest:H2};
    expect(()=>renderScreenplayLineBookCsv({lineBook:book,timing:{...timing,episodeId:'other-ep'},source:src})).toThrowError(ScreenplayError);
    const badRange=structuredClone(timing);badRange.total={minMs:500,maxMs:100};
    expect(()=>renderScreenplayLineBookCsv({lineBook:book,timing:badRange,source:src})).toThrowError(ScreenplayError);
    const dupScene=structuredClone(timing);dupScene.scenes.push(structuredClone(dupScene.scenes[0]!));
    expect(()=>renderScreenplayLineBookCsv({lineBook:book,timing:dupScene,source:src})).toThrowError(ScreenplayError);
    const missingLineTiming=structuredClone(timing);missingLineTiming.scenes[0]!.beats.forEach(b=>{b.lines=[];});
    expect(()=>renderScreenplayLineBookCsv({lineBook:book,timing:missingLineTiming,source:src})).toThrowError(ScreenplayError);

    // Script text errors: mismatched episode, bad hook, bad module, bad line order, duplicate speaker/scene/beat, bad timing range/pause, bad lineCount/lipSync
    expect(()=>renderScreenplayScriptText({draft:{...f.draft,episodeId:'other-ep'},timing,lineBook:book})).toThrowError(ScreenplayError);
    expect(()=>renderScreenplayScriptText({draft:{...f.draft,openingHook:{beatId:'missing-beat',type:'mystery',reason:'r'}},timing,lineBook:book})).toThrowError(ScreenplayError);
    expect(()=>renderScreenplayScriptText({draft:{...f.draft,modules:[{moduleId:'m',beatIds:['missing-beat']}]},timing,lineBook:book})).toThrowError(ScreenplayError);
    const badTextLine=structuredClone(book);badTextLine.speakers[0]!.lines[0]!.text='tampered';
    expect(()=>renderScreenplayScriptText({draft:f.draft,timing,lineBook:badTextLine})).toThrowError(ScreenplayError);
    const dupSpeaker=structuredClone(book);dupSpeaker.speakers.push(structuredClone(dupSpeaker.speakers[0]!));
    expect(()=>renderScreenplayScriptText({draft:f.draft,timing,lineBook:dupSpeaker})).toThrowError(ScreenplayError);
    const badLipText=structuredClone(book);badLipText.speakers[0]!.lines[0]!.lipSync='never';
    expect(()=>renderScreenplayScriptText({draft:f.draft,timing,lineBook:badLipText})).toThrowError(ScreenplayError);
    const badBookCount=structuredClone(book);badBookCount.speakers=[];
    expect(()=>renderScreenplayScriptText({draft:f.draft,timing,lineBook:badBookCount})).toThrowError(ScreenplayError);
    const badTimingRange=structuredClone(timing);badTimingRange.total={minMs:999,maxMs:1};
    expect(()=>renderScreenplayScriptText({draft:f.draft,timing:badTimingRange,lineBook:book})).toThrowError(ScreenplayError);
    const dupDraftScene=structuredClone(f.draft);dupDraftScene.scenes.push(structuredClone(dupDraftScene.scenes[0]!));
    const dupTimingScene=structuredClone(timing);dupTimingScene.scenes.push(structuredClone(dupTimingScene.scenes[0]!));
    expect(()=>renderScreenplayScriptText({draft:dupDraftScene,timing:dupTimingScene,lineBook:book})).toThrowError(ScreenplayError);
    const badPauseTiming=structuredClone(timing);badPauseTiming.scenes[0]!.beats[0]!.plannedPause={minMs:999,maxMs:1000};
    expect(()=>renderScreenplayScriptText({draft:f.draft,timing:badPauseTiming,lineBook:book})).toThrowError(ScreenplayError);
    // Non-null locationId happy path
    const locDraft=structuredClone(f.draft);locDraft.scenes[0]!.locationId=f.context.locations[0]?.id??'loc-1';
    expect(renderScreenplayScriptText({draft:locDraft,timing,lineBook:book})).toContain(locDraft.scenes[0]!.locationId!);
  });
});
