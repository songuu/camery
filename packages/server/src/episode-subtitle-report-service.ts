import {EpisodeSubtitleReportSubmissionCommandSchema,EpisodeSubtitleReportServiceReceiptSchema,type EpisodeSubtitleReportSubmissionCommand,type EpisodeSubtitleReportServiceReceipt} from '@camery/ir/episode-subtitles';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeSubtitleReportServiceBoundary{readonly command:Readonly<EpisodeSubtitleReportSubmissionCommand>;readonly requestDigest:string;readonly receipt:EpisodeSubtitleReportServiceReceipt}

/** Captures a subtitle review request without editing text or claiming timing acceptance. */
export function captureEpisodeSubtitleReportServiceBoundary(input:unknown):EpisodeSubtitleReportServiceBoundary{
  const command=captureProjectCommand(EpisodeSubtitleReportSubmissionCommandSchema,input,'episode subtitle report submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode subtitle report request digest');
  const receipt=EpisodeSubtitleReportServiceReceiptSchema.parse({contractVersion:1,operation:'episode_subtitle_report_submission',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'episode_subtitle_report_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
