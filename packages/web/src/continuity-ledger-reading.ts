import {ContinuityLedgerSchema,CONTINUITY_LEDGER_BYTES,ContinuityDraftSchema,CONTINUITY_DRAFT_BYTES,type ContinuityLedger,type ContinuityDraft} from '@camery/ir';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';

export interface ContinuityLedgerReadBinding{nativeProjectId:string;episodeId:string;snapshotRevision:number;counts?:{facts:number;knowledge:number;characters:number;threads:number}}
/** Full-value callers establish the transport digest first; this keeps the ledger in that exact source window. */
export function captureContinuityLedgerForReading(input:unknown,binding:ContinuityLedgerReadBinding):ContinuityLedger{
  let ledger:ContinuityLedger;
  try{ledger=ContinuityLedgerSchema.parse(snapshotJson(input,CONTINUITY_LEDGER_BYTES,8192));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
  if(ledger.projectId!==binding.nativeProjectId||ledger.episodeId!==binding.episodeId||ledger.snapshotRevision!==binding.snapshotRevision||binding.counts&&(['facts','knowledge','characters','threads'] as const).some(key=>ledger[key].length!==binding.counts![key]))throw new ApiError('BAD_RESPONSE');
  return ledger;
}

export function captureContinuityDraftForReading(input:unknown,episodeId:string):ContinuityDraft{
  let draft:ContinuityDraft;try{draft=ContinuityDraftSchema.parse(snapshotJson(input,CONTINUITY_DRAFT_BYTES,2048));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
  if(draft.episodeId!==episodeId)throw new ApiError('BAD_RESPONSE');return draft;
}
/** Literal field-value search preserves the source text; JSON keys and escaping are not content matches. */
export function continuityRecordContains(value:unknown,needle:string):boolean{if(typeof value==='string')return value.includes(needle);if(typeof value==='number')return String(value).includes(needle);if(Array.isArray(value))return value.some(item=>continuityRecordContains(item,needle));if(value!==null&&typeof value==='object')return Object.values(value).some(item=>continuityRecordContains(item,needle));return false;}
