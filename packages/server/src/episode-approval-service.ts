import {EpisodeApprovalAuditEventSchema,EpisodeApprovalServiceReceiptSchema,EpisodeApprovalSubmissionCommandSchema,EPISODE_APPROVAL_SUBMISSION_BYTES,prepareEpisodeApprovalAuditEvent,type EpisodeApprovalAuditEvent,type EpisodeApprovalServiceReceipt,type EpisodeApprovalSubmissionCommand} from '@camery/ir/episode-approval-record';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeApprovalServiceBoundary{
  readonly command:Readonly<EpisodeApprovalSubmissionCommand>;
  readonly requestDigest:string;
  readonly receipt:EpisodeApprovalServiceReceipt;
  readonly audit:EpisodeApprovalAuditEvent;
}

/**
 * Captures the future service boundary without pretending to authorize or
 * persist a local approval record. The real application layer must replace
 * the unresolved receipt after identity, role and transaction checks.
 */
export function captureEpisodeApprovalServiceBoundary(input:unknown,now=()=>new Date().toISOString()):EpisodeApprovalServiceBoundary{
  const command=captureProjectCommand(EpisodeApprovalSubmissionCommandSchema,input,'episode approval service submission',EPISODE_APPROVAL_SUBMISSION_BYTES),requestDigest=projectCommandDigest(command,EPISODE_APPROVAL_SUBMISSION_BYTES,'episode approval service request digest'),record=command.record;
  const receipt=EpisodeApprovalServiceReceiptSchema.parse({contractVersion:1,operation:'episode_approval_submit',requestKey:command.requestKey,requestDigest,sourceDigest:record.sourceDigest,episode:record.episode,rendition:record.rendition,state:'unresolved',serverRevision:null,authorization:'not_evaluated',auditEventDigest:null,receivedAt:now(),meaning:'approval_service_receipt'});
  const prepared=prepareEpisodeApprovalAuditEvent(record,'service_receipt'),audit=EpisodeApprovalAuditEventSchema.parse({...prepared,requestKey:command.requestKey,reason:'Service boundary captured the command; authentication, authorization, persistence and delivery are not configured.',recordedAt:receipt.receivedAt});
  return freeze({command,requestDigest,receipt,audit});
}
