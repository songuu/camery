import {EpisodeRightsLedgerSubmissionCommandSchema,EpisodeRightsLedgerServiceReceiptSchema,type EpisodeRightsLedgerSubmissionCommand,type EpisodeRightsLedgerServiceReceipt} from '@camery/ir/episode-rights-ledger';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeRightsLedgerServiceBoundary{readonly command:Readonly<EpisodeRightsLedgerSubmissionCommand>;readonly requestDigest:string;readonly receipt:EpisodeRightsLedgerServiceReceipt}

/** Captures a rights review request without signing consent or changing the ledger. */
export function captureEpisodeRightsLedgerServiceBoundary(input:unknown):EpisodeRightsLedgerServiceBoundary{
  const command=captureProjectCommand(EpisodeRightsLedgerSubmissionCommandSchema,input,'episode rights ledger submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode rights ledger request digest');
  const receipt=EpisodeRightsLedgerServiceReceiptSchema.parse({contractVersion:1,operation:'episode_rights_ledger_submission',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'rights_ledger_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
