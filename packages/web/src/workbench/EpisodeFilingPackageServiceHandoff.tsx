import {useEffect,useState} from 'react';
import type {EpisodeFilingPackage,EpisodeFilingPackageServiceReceipt} from '@camery/ir/episode-filing-package';
import {createEpisodeFilingPackageSubmissionCommand,exportEpisodeFilingPackageSubmissionCommand,readEpisodeFilingPackageServiceReceipt} from './episode-filing-data.js';
import {ApiError} from '../api.js';

export function EpisodeFilingPackageServiceHandoff(props:{filing:EpisodeFilingPackage;disabled:boolean;onError:(message:string)=>void}){
  const {filing,disabled,onError}=props,[requestKey,setRequestKey]=useState('filing-package-'+filing.sourceDigest.slice(0,48)),[reason,setReason]=useState('备案材料二进制文件尚未生成；保留为未决请求。'),[receipt,setReceipt]=useState<EpisodeFilingPackageServiceReceipt|null>(null);
  useEffect(()=>{setRequestKey('filing-package-'+filing.sourceDigest.slice(0,48));setReason('备案材料二进制文件尚未生成；保留为未决请求。');setReceipt(null);},[filing.sourceDigest,filing.episode.id,filing.episode.version,filing.rendition.id,filing.rendition.version]);
  function exportRequest(){try{exportEpisodeFilingPackageSubmissionCommand(createEpisodeFilingPackageSubmissionCommand(filing,{requestKey,reason}));}catch(error){onError(error instanceof Error?error.message:'备案材料包请求无效');}}
  async function read(file:File){setReceipt(null);try{setReceipt(await readEpisodeFilingPackageServiceReceipt(file,filing,requestKey));}catch(error){onError(error instanceof ApiError?'备案材料包回执与当前来源或请求键不匹配':'备案材料包回执文件无效');}}
  return <section aria-label="备案材料包服务交接"><h5>备案材料包服务交接</h5><p>只保存材料包生成请求和原回执，不代表 PDF、XLSX、备案提交或法务签核已经完成。</p><fieldset disabled={disabled}><legend>生成请求</legend><label>请求键<input value={requestKey} maxLength={128} onChange={event=>setRequestKey(event.currentTarget.value)}/></label><label>理由<textarea value={reason} maxLength={2000} onChange={event=>setReason(event.currentTarget.value)}/></label><button type="button" onClick={exportRequest}>导出备案材料包请求声明</button><label>读取材料包服务回执<input type="file" accept=".json,application/json" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void read(file);}}/></label></fieldset>{receipt&&<p>材料包回执：{receipt.state} · 鉴权 {receipt.authorization} · 服务修订 {receipt.serverRevision??'未确认'}。</p>}</section>;
}
