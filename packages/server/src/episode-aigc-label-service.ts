import {EpisodeAigcLabelSubmissionCommandSchema,EpisodeAigcLabelServiceReceiptSchema,type EpisodeAigcLabelSubmissionCommand,type EpisodeAigcLabelServiceReceipt} from '@camery/ir/episode-aigc-label';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeAigcLabelServiceBoundary{readonly command:Readonly<EpisodeAigcLabelSubmissionCommand>;readonly requestDigest:string;readonly receipt:EpisodeAigcLabelServiceReceipt}

/** Captures an AIGC review request without inspecting media or changing labels. */
export function captureEpisodeAigcLabelServiceBoundary(input:unknown):EpisodeAigcLabelServiceBoundary{
  const command=captureProjectCommand(EpisodeAigcLabelSubmissionCommandSchema,input,'episode AIGC label submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode AIGC label request digest');
  const receipt=EpisodeAigcLabelServiceReceiptSchema.parse({contractVersion:1,operation:'episode_aigc_label_submission',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'aigc_label_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
