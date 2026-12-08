import {ScreenplayProductionRecordSchema,type ScreenplayProductionRecord} from '@camery/ir/screenplay-production';
import {ScreenplayRecordsHeaderSchema,type ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {screenplayEditorialReference,type ScreenplayEditorialReference} from './screenplay-editorial-navigation.js';

/** The production observation and the separately read reviewed output must refer to the same original review. */
export function productionEditorialReference(recordInput:unknown,episodeId:string,headerInput:unknown):ScreenplayEditorialReference{
  let record:ScreenplayProductionRecord,header:ScreenplayRecordsHeader;
  try{record=ScreenplayProductionRecordSchema.parse(snapshotJson(recordInput,262144,65536));header=ScreenplayRecordsHeaderSchema.parse(snapshotJson(headerInput,983040,65536));}
  catch{throw new ApiError('BAD_RESPONSE');}
  const episode=record.episodes.find(row=>row.episodeId===episodeId);
  if(!episode?.preparationDigest||!episode.reviewDigest)throw new ApiError('INVALID_REQUEST');
  if(header.variant!=='reviewed'||header.review===null||header.tenantId!==record.tenantId||header.projectKey!==record.projectKey
    ||header.nativeProjectId!==record.nativeProjectId||header.episode.id!==episode.episodeId||header.episode.number!==episode.number
    ||header.candidateId!==episode.candidateId||header.preparationDigest!==episode.preparationDigest||header.review.digest!==episode.reviewDigest)throw new ApiError('CONFLICT');
  // The reviewer can be another human; the navigation subject remains the owner reading this production.
  return screenplayEditorialReference(header,record.subjectId);
}
