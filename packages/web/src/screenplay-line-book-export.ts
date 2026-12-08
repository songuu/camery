import {renderScreenplayLineBookText,renderScreenplayLineBookCsv,ScreenplayError,type ScreenplayTiming} from '@camery/script/screenplay';
import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {ApiError,type ApiClient} from './api.js';
import {readScreenplayOutputRecord} from './screenplay-output-read.js';

/** Use the complete output section, not the currently filtered or paginated line-book rows. */
export async function exportScreenplayLineBookText(client:Pick<ApiClient,'screenplayRecordsPage'|'screenplayRecordsValue'>,projectId:string,tenantId:string,header:ScreenplayRecordsHeader,signal:AbortSignal,isCurrent:()=>boolean):Promise<Blob>{
  const active=()=>{if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');};active();
  const value=await readScreenplayOutputRecord(client,projectId,tenantId,header,signal,isCurrent);active();
  let text:string;try{text=renderScreenplayLineBookText(value['lineBook']);}catch(problem){throw new ApiError(problem instanceof ScreenplayError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'BAD_RESPONSE');}active();
  const source=`CAMERY / 原编剧台词本\n项目：${projectId}\n候选：${header.candidateId}\n变体：${header.variant}\n原输出摘要：${header.outputDigest}\n原报告摘要：${header.reportDigest}\n原生采用与交接证明未加载；本文件是已存输出的可读副本。\n\n`;
  const blob=new Blob([source,text],{type:'text/plain;charset=utf-8'});if(blob.size>8_388_608)throw new ApiError('INPUT_LIMIT');return blob;
}

/** The full original output supplies both the dialogue and its own per-line estimates. */
export async function exportScreenplayLineBookCsv(client:Pick<ApiClient,'screenplayRecordsPage'|'screenplayRecordsValue'>,projectId:string,tenantId:string,header:ScreenplayRecordsHeader,signal:AbortSignal,isCurrent:()=>boolean):Promise<Blob>{
  const active=()=>{if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');};active();
  const value=await readScreenplayOutputRecord(client,projectId,tenantId,header,signal,isCurrent);active();
  let csv:string;
  try{csv=renderScreenplayLineBookCsv({lineBook:value['lineBook'],timing:value['timing'],source:{projectKey:projectId,candidateId:header.candidateId,variant:header.variant,outputDigest:header.outputDigest,reportDigest:header.reportDigest}});}
  catch(problem){throw new ApiError(problem instanceof ScreenplayError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'BAD_RESPONSE');}
  // The renderer captured timing with the domain schema; also bind it to the selected report header.
  const timing=value['timing'] as ScreenplayTiming;
  if(timing.scenes.length!==header.counts.scenes||timing.scenes.reduce((sum,scene)=>sum+scene.beats.length,0)!==header.counts.beats||timing.profile.id!==header.speechProfile.id||timing.profile.version!==header.speechProfile.version||timing.basis!==header.basis||timing.total.minMs!==header.estimated.minMs||timing.total.maxMs!==header.estimated.maxMs)throw new ApiError('BAD_RESPONSE');
  active();const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});if(blob.size>8_388_608)throw new ApiError('INPUT_LIMIT');return blob;
}
