import {EpisodeReleaseTrialDeploymentCommandSchema,EpisodeReleaseTrialDeploymentReceiptSchema,type EpisodeReleaseTrialDeploymentCommand,type EpisodeReleaseTrialDeploymentReceipt} from '@camery/ir/episode-release-trial';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeReleaseTrialServiceBoundary{readonly command:Readonly<EpisodeReleaseTrialDeploymentCommand>;readonly requestDigest:string;readonly receipt:EpisodeReleaseTrialDeploymentReceipt}

/** Captures a trial deployment request without claiming authorization, persistence or deployment. */
export function captureEpisodeReleaseTrialServiceBoundary(input:unknown):EpisodeReleaseTrialServiceBoundary{
  const command=captureProjectCommand(EpisodeReleaseTrialDeploymentCommandSchema,input,'episode release trial deployment submission',524288),requestDigest=projectCommandDigest(command,524288,'episode release trial deployment request digest');
  const receipt=EpisodeReleaseTrialDeploymentReceiptSchema.parse({contractVersion:1,operation:'episode_release_trial_deployment',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'release_trial_deployment_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
