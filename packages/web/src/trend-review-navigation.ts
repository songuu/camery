import type {TrendReviewProgress} from '@camery/ir/trend-review-progress';
import type {TrendReviewAnswerPreparation,TrendReviewAnswerReceipt} from '@camery/ir/trend-review-answer';
import type {TrendReviewReadingHandoff} from './trend-review-reading-handoff.js';

/** A UI handoff from a real owned progress response, never a guessed report ID. */
export interface TrendReviewArchiveNavigation{progress:TrendReviewProgress;sequence:number}
export interface TrendReviewAnswerNavigation{preparation:Readonly<TrendReviewAnswerPreparation>;sequence:number}
export interface TrendReviewAnswerConfirmation{receipt:TrendReviewAnswerReceipt;sequence:number}
export interface TrendReviewReadingNavigation extends TrendReviewReadingHandoff{sequence:number}
