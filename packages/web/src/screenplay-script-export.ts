import {renderScreenplayScriptText,ScreenplayError} from '@camery/script/screenplay';
import type {ScreenplayDraft,ScreenplayTiming} from '@camery/script/screenplay';
import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {ApiError,type ApiClient} from './api.js';
import {readScreenplayOutputRecord} from './screenplay-output-read.js';

/** Read one original output and preserve all authored scenes/beats/voices, never the visible subset. */
export async function exportScreenplayScriptText(client:Pick<ApiClient,'screenplayRecordsPage'|'screenplayRecordsValue'>,projectId:string,tenantId:string,header:ScreenplayRecordsHeader,signal:AbortSignal,isCurrent:()=>boolean):Promise<Blob>{
  const active=()=>{if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');};active();
  const value=await readScreenplayOutputRecord(client,projectId,tenantId,header,signal,isCurrent);active();
  let text:string;try{text=renderScreenplayScriptText({draft:value['draft'],timing:value['timing'],lineBook:value['lineBook']});}catch(problem){throw new ApiError(problem instanceof ScreenplayError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'BAD_RESPONSE');}active();
  // The renderer captured these exact JSON values with the domain schemas before accessing the original counts.
  const draft=value['draft'] as ScreenplayDraft,timing=value['timing'] as ScreenplayTiming;
  if(draft.scenes.length!==header.counts.scenes||draft.scenes.reduce((sum,scene)=>sum+scene.beats.length,0)!==header.counts.beats||timing.profile.id!==header.speechProfile.id||timing.profile.version!==header.speechProfile.version||timing.basis!==header.basis||timing.total.minMs!==header.estimated.minMs||timing.total.maxMs!==header.estimated.maxMs)throw new ApiError('BAD_RESPONSE');
  const source=`CAMERY / 原编剧节拍剧本\n项目：${projectId}\n候选：${header.candidateId}\n变体：${header.variant}\n分集：${header.episode.number} · ${header.episode.id}\n目标时长：${header.episode.targetSeconds} 秒（目标不是实测）\n原输出摘要：${header.outputDigest}\n原报告摘要：${header.reportDigest}\n原上下文摘要：${header.contextDigest}\n来源状态：${header.sourceStatus} · 基线当前性：${header.baseCurrentness}\n原生采用与交接证明未加载；本文件不是正式定稿、四账采用或法律签核证明。\n\n`;
  const blob=new Blob([source,text],{type:'text/plain;charset=utf-8'});if(blob.size>8_388_608)throw new ApiError('INPUT_LIMIT');active();return blob;
}
