import {QualityFindingSchema,type QualityFinding} from '@camery/script/quality/contracts';
import type {EditorialHeader,EditorialPageQuery} from '@camery/ir/editorial-review';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';

export const EDITORIAL_FINDING_BYTES=131072;
export function canReadEditorialFinding(query:EditorialPageQuery):boolean{return query.kind==='quality'&&['structural','configured','findings'].includes(query.section);}
/** This locates a stored text finding in its actual report; it does not re-evaluate the issue against today's script. */
export function captureEditorialQualityFinding(input:unknown,header:EditorialHeader,query:EditorialPageQuery):QualityFinding{
  if(!canReadEditorialFinding(query)||header.kind!=='quality'||query.runId!==header.runId||query.expectedReportDigest!==header.reportDigest)throw new ApiError('INVALID_REQUEST');
  const sources=header.sources.filter(source=>source.cycle===query.cycle);if(sources.length!==1)throw new ApiError('BAD_RESPONSE');
  let finding:QualityFinding;
  try{finding=QualityFindingSchema.parse(snapshotJson(input,EDITORIAL_FINDING_BYTES,256));}catch(error){if(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
  const source=sources[0]!,issue=finding.issue,origin=query.section==='structural'?'structural':query.section==='configured'?'configured':'model';
  if(finding.sourceDigest!==source.digest||finding.origin!==origin||query.section==='findings'&&finding.phase!==query.phase||finding.id!==issue.issueId||issue.scope.tenantId!==header.tenantId||issue.scope.projectId!==header.projectKey||issue.objectId!==source.objectId||issue.evidenceScope!=='text')throw new ApiError('BAD_RESPONSE');
  for(const entry of finding.evidence){if(!entry.path.startsWith('/')||/~(?![01])/u.test(entry.path)||(entry.quote===null?(entry.start!==null||entry.end!==null):(entry.start===null||entry.end===null||entry.end<=entry.start||entry.end-entry.start!==entry.quote.length)))throw new ApiError('BAD_RESPONSE');}
  return finding;
}
