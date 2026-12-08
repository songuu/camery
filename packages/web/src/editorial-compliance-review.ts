import {EditorialComplianceStoredReviewSchema,EDITORIAL_COMPLIANCE_COMMAND_BYTES,type EditorialComplianceStoredReview} from '@camery/ir/editorial-compliance';
import type {EditorialHeader,EditorialPageQuery} from '@camery/ir/editorial-review';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {screenplayPreparationHash} from './screenplay-prepare-pending.js';

export function canReadComplianceStoredReview(query:EditorialPageQuery):boolean{return query.kind==='compliance'&&query.section==='human_reviews';}
/** Bind the immutable historical decision independently from the complete-value transport digest. */
export async function captureComplianceStoredReview(input:unknown,header:EditorialHeader,query:EditorialPageQuery):Promise<EditorialComplianceStoredReview>{
  if(!canReadComplianceStoredReview(query)||header.kind!=='compliance'||query.runId!==header.runId||query.expectedReportDigest!==header.reportDigest||query.cycle!==undefined||query.phase!==undefined)throw new ApiError('INVALID_REQUEST');
  let record:EditorialComplianceStoredReview;
  try{record=EditorialComplianceStoredReviewSchema.parse(snapshotJson(input,EDITORIAL_COMPLIANCE_COMMAND_BYTES,65536));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
  if(record.key.tenantId!==header.tenantId||record.key.projectId!==header.projectKey||record.key.runId!==header.runId||record.runDigest!==header.runDigest||(query.batchIndex===undefined?record.target.kind!=='literal':record.target.kind!=='model'||record.target.index!==query.batchIndex))throw new ApiError('BAD_RESPONSE');
  const {digest,...body}=record;let calculated:string;
  try{calculated=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}
  if(calculated!==digest)throw new ApiError('BAD_RESPONSE');
  return record;
}
