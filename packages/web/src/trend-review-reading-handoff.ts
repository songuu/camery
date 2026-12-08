import {snapshotJson} from '@camery/methods/json';
import {TREND_ARCHIVE_EXPORT_BYTES,TrendArchiveHeaderSchema,type TrendArchiveHeader} from '@camery/ir/trend-archive';
import {TrendReviewExportSchema,type TrendReviewExport} from '@camery/ir/trend-review-files';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export interface TrendReviewReadingOwner{tenantId:string;projectId:string;userId:string}
/** Blob is the complete, digest-checked original record value, not a page or a reconstructed report. */
export interface TrendReviewReadingHandoff{header:TrendArchiveHeader;blob:Blob}
export function captureTrendReviewReadingHandoff(value:TrendReviewReadingHandoff):Readonly<TrendReviewReadingHandoff>{
  let header:TrendArchiveHeader;
  try{header=TrendArchiveHeaderSchema.parse(snapshotJson(value.header,262144));}
  catch{throw new ApiError('BAD_RESPONSE');}
  if(!(value.blob instanceof Blob)||value.blob.size<1||value.blob.size>TREND_ARCHIVE_EXPORT_BYTES)throw new ApiError('INPUT_LIMIT');
  freezeScreenplayPreparation(header);return Object.freeze({header,blob:value.blob});
}
function active(signal:AbortSignal,isCurrent:()=>boolean){if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');}
/** Decode on explicit acceptance, preserving exact archive ownership, report bytes and historical source metadata. */
export async function readTrendReviewReadingHandoff(input:TrendReviewReadingHandoff,owner:TrendReviewReadingOwner,signal:AbortSignal,isCurrent:()=>boolean):Promise<TrendReviewExport>{
  active(signal,isCurrent);const {header,blob}=captureTrendReviewReadingHandoff(input);
  if(header.tenantId!==owner.tenantId||header.projectKey!==owner.projectId||header.subjectId!==owner.userId)throw new ApiError('BAD_RESPONSE');
  const bytes=await blob.arrayBuffer();active(signal,isCurrent);
  if(bytes.byteLength>TREND_ARCHIVE_EXPORT_BYTES)throw new ApiError('INPUT_LIMIT');
  let value:unknown;
  try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('BAD_RESPONSE');}
  const parsed=TrendReviewExportSchema.safeParse(value);if(!parsed.success)throw new ApiError('BAD_RESPONSE');
  const bundle=parsed.data,report=bundle.report,analysis=report.analysis,coverage=analysis.coverage;
  const sourceState=report.kind==='native_trend_differentiation'?report.sourceState:report.candidateState;
  if(bundle.tenantId!==header.tenantId||bundle.projectId!==header.projectKey||bundle.subjectId!==header.subjectId||bundle.taskId!==header.taskId||bundle.reportId!==header.reportId||bundle.reportDigest!==header.reportDigest||bundle.requestDigest!==header.requestDigest||bundle.createdAt!==header.createdAt
    ||JSON.stringify(report.source)!==JSON.stringify(header.source)||report.results[0]!.segment.text!==header.selectedText||sourceState!==header.capturedSourceState
    ||report.currentSnapshotRevision!==header.capturedSnapshotRevision||report.currentWriteVersion!==header.capturedWriteVersion||(report.kind==='candidate_trend_differentiation'?report.currentPreviewRevision:null)!==header.capturedPreviewRevision
    ||analysis.configVersion!==header.analysis.configVersion||analysis.configHash!==header.analysis.configHash||analysis.asOf!==header.analysis.asOf||analysis.windowStart!==header.analysis.windowStart||analysis.evidenceHash!==header.analysis.evidenceHash
    ||coverage.observationCount!==header.analysis.observationCount||coverage.collectorIds.length!==header.analysis.collectorCount||coverage.platforms.length!==header.analysis.platformCount
    ||report.results.length!==header.mechanisms.length||header.mechanisms.some((item,index)=>{const result=report.results[index]!;return item.index!==index||item.mechanism!==result.segment.mechanism||item.status!==result.status||item.distinctItemCount!==result.distinctItemCount||item.minDistinctItems!==result.minDistinctItems||item.matchCount!==result.matches.length||item.segmentOccurrenceCount!==result.segmentPositions.length||item.sourceOccurrenceCount!==result.sourcePositions.length;}))throw new ApiError('BAD_RESPONSE');
  let digest:string;try{digest=await screenplayPreparationHash(report);}catch{throw new ApiError('HASH_FAILED');}
  active(signal,isCurrent);if(digest!==header.reportDigest)throw new ApiError('BAD_RESPONSE');
  freezeScreenplayPreparation(bundle);return bundle;
}
