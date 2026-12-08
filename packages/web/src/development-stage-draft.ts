import type {FoundationOutput,EpisodeOutput} from '@camery/script/contracts';
import type {DevelopmentRunView} from '@camery/script/http';

export type DevelopmentReviewStage='foundation'|'episodes';
export type DevelopmentReviewMode='original'|'review';
interface DraftFields{reason:string;mode:DevelopmentReviewMode}
export type DevelopmentStageDraft=
  |(DraftFields&{stage:'foundation';output:FoundationOutput})
  |(DraftFields&{stage:'episodes';output:EpisodeOutput});

/** Human edits belong to one immutable stage and its actual upstream; a redo is a different draft. */
export function developmentStageDraftKey(detail:DevelopmentRunView,stage:DevelopmentReviewStage):string{
  const record=detail[stage],inherited=detail.origin?.foundation;
  return JSON.stringify([
    detail.runId,detail.runDigest,detail.brief.briefId,detail.brief.revision,detail.brief.digest,
    stage,record.candidate?.digest??null,record.review?.digest??null,
    ...(stage==='episodes'?[detail.foundation.candidate?.digest??null,detail.foundation.review?.digest??null]:[]),
    inherited?[inherited.runId,inherited.runDigest,inherited.candidateDigest,inherited.reviewDigest]:null,
  ]);
}
