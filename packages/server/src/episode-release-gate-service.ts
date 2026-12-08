import {EpisodeReleaseGateSubmissionCommandSchema,EpisodeReleaseGateServiceReceiptSchema,type EpisodeReleaseGateSubmissionCommand,type EpisodeReleaseGateServiceReceipt} from '@camery/ir/episode-release-gate';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeReleaseGateServiceBoundary{readonly command:Readonly<EpisodeReleaseGateSubmissionCommand>;readonly requestDigest:string;readonly receipt:EpisodeReleaseGateServiceReceipt}

/** Captures a gate submission without approving, publishing or sending notifications. */
export function captureEpisodeReleaseGateServiceBoundary(input:unknown):EpisodeReleaseGateServiceBoundary{
  const command=captureProjectCommand(EpisodeReleaseGateSubmissionCommandSchema,input,'episode release gate submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode release gate request digest');
  const receipt=EpisodeReleaseGateServiceReceiptSchema.parse({contractVersion:1,operation:'episode_release_gate_submission',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'release_gate_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
