import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {ApiError,type ApiClient} from './api.js';
import {readScreenplayRecordsValue} from './screenplay-records-download.js';
import {screenplayPreparationHash} from './screenplay-prepare-pending.js';

/** Readable exports start from the one complete original output, independent of current page filters. */
export async function readScreenplayOutputRecord(client:Pick<ApiClient,'screenplayRecordsPage'|'screenplayRecordsValue'>,projectId:string,tenantId:string,header:ScreenplayRecordsHeader,signal:AbortSignal,isCurrent:()=>boolean):Promise<Record<string,unknown>>{
  const active=()=>{if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');};active();
  const query={candidateId:header.candidateId,variant:header.variant,expectedReportDigest:header.reportDigest,section:'output_record' as const,limit:1},page=await client.screenplayRecordsPage(projectId,query,tenantId,signal);active();
  const row=page.items[0];if(page.total!==1||page.nextCursor!==null||page.items.length!==1||!row||row.index!==0)throw new ApiError('BAD_RESPONSE');
  const original=await readScreenplayRecordsValue(client,projectId,tenantId,{candidateId:header.candidateId,variant:header.variant,expectedReportDigest:header.reportDigest,section:'output_record',expectedSliceDigest:page.sliceDigest,index:0,expectedDigest:row.record.digest},row.record,signal,isCurrent);active();
  const output:unknown=JSON.parse(await original.text());active();if(!output||typeof output!=='object'||Array.isArray(output))throw new ApiError('BAD_RESPONSE');const value=output as Record<string,unknown>,scope=value['scope'],book=value['lineBook'];
  if(!scope||typeof scope!=='object'||Array.isArray(scope)||(scope as Record<string,unknown>)['tenantId']!==tenantId||(scope as Record<string,unknown>)['projectId']!==projectId||value['contextDigest']!==header.contextDigest||value['digest']!==header.outputDigest||!book||typeof book!=='object'||Array.isArray(book)||(book as Record<string,unknown>)['episodeId']!==header.episode.id||(book as Record<string,unknown>)['title']!==header.draftTitle||(book as Record<string,unknown>)['lineCount']!==header.counts.lines)throw new ApiError('BAD_RESPONSE');
  const {digest,...body}=value;if(await screenplayPreparationHash(body)!==digest)throw new ApiError('BAD_RESPONSE');active();return value;
}
