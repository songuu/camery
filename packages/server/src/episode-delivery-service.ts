import {EpisodeDeliverySubmissionCommandSchema,EpisodeDeliveryServiceReceiptSchema,type EpisodeDeliverySubmissionCommand,type EpisodeDeliveryServiceReceipt} from '@camery/ir/episode-delivery';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeDeliveryServiceBoundary{readonly command:Readonly<EpisodeDeliverySubmissionCommand>;readonly requestDigest:string;readonly receipt:EpisodeDeliveryServiceReceipt}

/** Captures a delivery request without writing media, running an editor or publishing a cut. */
export function captureEpisodeDeliveryServiceBoundary(input:unknown):EpisodeDeliveryServiceBoundary{
  const command=captureProjectCommand(EpisodeDeliverySubmissionCommandSchema,input,'episode delivery submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode delivery request digest');
  const receipt=EpisodeDeliveryServiceReceiptSchema.parse({contractVersion:1,operation:'episode_delivery_submission',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'episode_delivery_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
