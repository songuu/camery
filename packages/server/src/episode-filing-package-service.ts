import {EpisodeFilingPackageSubmissionCommandSchema,EpisodeFilingPackageServiceReceiptSchema,type EpisodeFilingPackageSubmissionCommand,type EpisodeFilingPackageServiceReceipt} from '@camery/ir/episode-filing-package';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeFilingPackageServiceBoundary{readonly command:Readonly<EpisodeFilingPackageSubmissionCommand>;readonly requestDigest:string;readonly receipt:EpisodeFilingPackageServiceReceipt}

/** Captures a filing request without rendering documents, signing materials or filing externally. */
export function captureEpisodeFilingPackageServiceBoundary(input:unknown):EpisodeFilingPackageServiceBoundary{
  const command=captureProjectCommand(EpisodeFilingPackageSubmissionCommandSchema,input,'episode filing package submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode filing package request digest');
  const receipt=EpisodeFilingPackageServiceReceiptSchema.parse({contractVersion:1,operation:'episode_filing_package_submission',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'filing_package_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
