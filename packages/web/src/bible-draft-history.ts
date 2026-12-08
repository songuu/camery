import type {BibleDraft} from './bible-review-state.js';
import {reduceDraftHistory,useDraftHistory,type DraftHistory,type DraftHistoryAction} from './draft-history.js';

export type BibleDraftHistory=DraftHistory<BibleDraft>;
export type BibleDraftHistoryAction=DraftHistoryAction<BibleDraft>;
/** Keep the original Bible port while both editors share the same bounded snapshot history. */
export function reduceBibleDraftHistory(state:BibleDraftHistory,action:BibleDraftHistoryAction):BibleDraftHistory{return reduceDraftHistory(state,action);}
export function useBibleDraftHistory(initial:()=>BibleDraft){return useDraftHistory(initial);}
