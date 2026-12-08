import {CONTINUITY_NEXT_PREVIOUS_BYTES,ContinuityNextPreviousSchema,type ContinuityNextHeader,type ContinuityNextPrevious} from '@camery/ir/continuity-next-episode';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {captureContinuityLedgerForReading} from './continuity-ledger-reading.js';

/** The caller has read and checked all bytes against header.sections.previous; no current predecessor is invented here. */
export function captureContinuityNextLedger(input:unknown,header:ContinuityNextHeader):ContinuityNextPrevious['previous']{
  let record:ContinuityNextPrevious;
  try{record=ContinuityNextPreviousSchema.parse(snapshotJson(input,CONTINUITY_NEXT_PREVIOUS_BYTES,8192));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
  const previous=record.previous,pin=header.previous;
  if(previous.scope.tenantId!==header.tenantId||previous.scope.projectId!==header.projectKey||previous.target.projectId!==header.nativeProjectId||previous.changeId!==header.candidateId||previous.changeId!==pin.changeId||previous.id!==pin.sourceCandidateId||previous.digest!==pin.proofDigest||previous.snapshot.id!==pin.snapshot.id||previous.snapshot.version!==pin.snapshot.version||previous.adoptedRevision!==pin.adoptedRevision||previous.adoptedRevision>header.snapshotRevision||previous.ledger.snapshotRevision>=previous.adoptedRevision||previous.ledger.episodeId===header.nextEpisode.id)throw new ApiError('BAD_RESPONSE');
  // Native tenant IDs and business tenant IDs are different namespaces; the original resolver binds the native target.
  const ledger=captureContinuityLedgerForReading(previous.ledger,{nativeProjectId:header.nativeProjectId,episodeId:header.sourceEpisodeId,snapshotRevision:previous.ledger.snapshotRevision});
  return {...previous,ledger};
}
