import type {BibleRunView,BibleStatus} from '@camery/bible/http';
import type {DevelopmentRunView,DevelopmentStatus} from '@camery/script/http';
import {OutlineSourceLocateQuerySchema,type OutlineSourceLocateQuery,type OutlineSourceSelection} from '@camery/script/outline/http';

export interface OutlineSourceNavigation {readonly sequence:number;readonly source:OutlineSourceSelection}

export function outlineHintFromBible(view:BibleRunView|null,status:BibleStatus|null):OutlineSourceLocateQuery|null {
  if(!view||!status||view.runId!==status.runId||!view.current||view.sourceChanged||status.sourceChanged||view.review?.status!=='confirmed'||status.reviewStatus!=='confirmed'||view.candidateDigest===null||view.candidateDigest!==status.candidateDigest)return null;
  const source=view.source;
  const parsed=OutlineSourceLocateQuerySchema.safeParse({kind:'bible',runId:view.runId,documentId:source.documentId,revision:source.revision,sourceDigest:source.sourceDigest,reviewDigest:view.review.digest});
  return parsed.success?Object.freeze(parsed.data):null;
}

export function outlineHintFromDevelopment(view:DevelopmentRunView|null,status:DevelopmentStatus|null):OutlineSourceLocateQuery|null {
  if(!view||!status||view.runId!==status.runId||view.sourceChanged||status.sourceChanged||view.foundation.review?.status!=='reviewed'||view.episodes.review?.status!=='reviewed'
    ||status.foundationReviewStatus!=='reviewed'||status.episodesReviewStatus!=='reviewed'||view.foundationCandidateDigest!==status.foundationCandidateDigest||view.episodesCandidateDigest!==status.episodesCandidateDigest)return null;
  const parsed=OutlineSourceLocateQuerySchema.safeParse({kind:'development',runId:view.runId,runDigest:view.runDigest,briefDigest:view.brief.digest,foundationReviewDigest:view.foundation.review.digest,episodesReviewDigest:view.episodes.review.digest});
  return parsed.success?Object.freeze(parsed.data):null;
}
