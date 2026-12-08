import type {NormalizedTrendSignal} from '../intake/contracts.js';

/** Rank observations are comparable only within the original platform/list/period/scope tuple. */
export function trendObservationGroupKey(record:NormalizedTrendSignal):string{const {platform,rank}=record;return JSON.stringify([platform,rank?.list??null,rank?.period??null,rank?.scope??null]);}
