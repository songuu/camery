import type {BibleCandidateView,BibleRunView} from '@camery/bible/http';
import type {BibleDraft} from './bible-review-state.js';

export type BibleReviewTab='entities'|'relations'|'claims'|'suggestions';
export interface BibleSessionDraft{draft:BibleDraft;tab:BibleReviewTab;mergeIds:string[];reason:string}

/** The parent owns tenant/project lifetime; each draft additionally belongs to one exact frozen candidate. */
export function bibleSessionDraftKey(detail:BibleRunView,candidate:BibleCandidateView):string{
  const source=detail.source;
  // runDigest is additive/optional in older views; receiving it later must not discard human edits.
  return JSON.stringify([detail.runId,detail.candidateDigest,candidate.digest,source.documentId,source.kind,source.format,source.revision,source.sourceDigest,source.originalDigest,source.totalCharacters,detail.review?.digest??null]);
}

/** Preserve unfinished names and currently invalid associations without treating them as a saved decision. */
export function cloneBibleSessionDraft(value:BibleSessionDraft):BibleSessionDraft{return structuredClone(value);}
