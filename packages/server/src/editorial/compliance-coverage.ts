import type {PrecheckReview} from '@camery/compliance/node';
import type {EditorialComplianceCoverageItem} from '@camery/ir/editorial-compliance-coverage';
import {editorialBytes} from './records.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {projectCommandDigest} from '../projects/project-command-data.js';

/** Summaries retain actual immutable audit records; a missing record never means the original task did not execute. */
export function complianceCoverageReview(record:PrecheckReview|null,expected:{key:{tenantId:string;projectId:string;runId:string};runDigest:string;target:EditorialComplianceCoverageItem['target'];resultDigest:string;findingCount:number}):EditorialComplianceCoverageItem['review']{
  if(!record)return null;
  if(record.key.tenantId!==expected.key.tenantId||record.key.projectId!==expected.key.projectId||record.key.runId!==expected.key.runId||record.runDigest!==expected.runDigest||record.resultDigest!==expected.resultDigest||record.dispositions.length!==expected.findingCount||projectCommandDigest(record.target,1024)!==projectCommandDigest(expected.target,1024))throw new ProjectApplicationError('STORAGE_FAILED','compliance review coverage binding');
  const value=editorialBytes(record);
  return {digest:record.digest,valueDigest:value.digest,byteLength:value.bytes.length,actorId:record.actorId,at:record.at,total:record.dispositions.length,confirmed:record.dispositions.filter(item=>item.decision==='confirm').length,dismissed:record.dispositions.filter(item=>item.decision==='dismiss').length,needsExpert:record.dispositions.filter(item=>item.decision==='needs_expert').length};
}
