import {TrendReviewExportSchema} from '@camery/ir/trend-review-files';
import type {TrendReviewExport} from '@camery/ir/trend-review-files';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import type {TrendReviewArchive,TrendReviewScope} from './review-archive.js';
import {TrendsError} from './contracts.js';

/** Read only, scoped by the trusted host. Returns a file payload; it neither writes a file nor opens a public route. */
export async function exportTrendReview(archive:Pick<TrendReviewArchive,'read'>,scope:TrendReviewScope,reportId:string):Promise<TrendReviewExport>{
  let captured:TrendReviewScope;try{captured=snapshotJson(scope,8192);}catch{throw new TrendsError('INVALID_INPUT','trend review export scope');}
  const value=await archive.read(captured,reportId);if(!value)throw new TrendsError('NOT_FOUND','trend review export');
  let payload:unknown;try{payload=snapshotJson({schema:'camery.trend-review-export/v1',...captured,reportId:value.reportId,requestDigest:value.requestDigest,reportDigest:value.reportDigest,createdAt:value.createdAt,report:value.report},67_174_400,100_000);}catch(error){throw new TrendsError(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'SOURCE_LIMIT':'STORAGE_FAILED','trend review export data');}
  const exported=TrendReviewExportSchema.safeParse(payload);
  if(!exported.success||exported.data.reportId!==reportId)throw new TrendsError('STORAGE_FAILED','trend review export binding');return exported.data;
}
