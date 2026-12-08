import {EpisodeSoundReportSubmissionCommandSchema,EpisodeSoundReportServiceReceiptSchema,type EpisodeSoundReportSubmissionCommand,type EpisodeSoundReportServiceReceipt} from '@camery/ir/episode-sound';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeSoundReportServiceBoundary{readonly command:Readonly<EpisodeSoundReportSubmissionCommand>;readonly requestDigest:string;readonly receipt:EpisodeSoundReportServiceReceipt}

/** Captures a sound report request without reading audio bytes or proving playback. */
export function captureEpisodeSoundReportServiceBoundary(input:unknown):EpisodeSoundReportServiceBoundary{
  const command=captureProjectCommand(EpisodeSoundReportSubmissionCommandSchema,input,'episode sound report submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode sound report request digest');
  const receipt=EpisodeSoundReportServiceReceiptSchema.parse({contractVersion:1,operation:'episode_sound_report_submission',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'episode_sound_report_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
