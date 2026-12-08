import type {TrendReviewPreset} from '@camery/ir/trend-review-start';
import type {TrendReviewTaskRegistry} from './review-task-registry.js';
import type {PostgresTrendDigestStore} from './repository.js';
import type {NativeTrendApplication} from './native-application.js';
import type {CandidateTrendApplication} from './candidate-application.js';
import type {TrendReviewProgressReaders} from './review-progress.js';
import type {TrendReviewAnswerPort} from './review-answer-store.js';

/** Intent saving stays separate from the optional capability that releases an original question gate. */
export interface TrendReviewStartOptions{
  readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly startsEnabled:boolean;
  readonly registry:Pick<TrendReviewTaskRegistry,'read'|'put'>&Partial<Pick<TrendReviewTaskRegistry,'catalog'>>;
  readonly native?:Pick<NativeTrendApplication,'text'>&Partial<Pick<NativeTrendApplication,'list'>>;readonly candidate?:Pick<CandidateTrendApplication,'text'>&Partial<Pick<CandidateTrendApplication,'list'>>;
  readonly configurations?:Pick<PostgresTrendDigestStore,'readConfiguration'>&Partial<Pick<PostgresTrendDigestStore,'listConfigurations'>>;
  readonly progress?:TrendReviewProgressReaders;
  readonly answers?:TrendReviewAnswerPort;
  presetFor?(projectId:string,role:TrendReviewPreset['role']):TrendReviewPreset|null;
}
