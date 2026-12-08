import {useEffect,useState} from 'react';
import type {EpisodeDemoSandbox} from '@camery/ir/episode-demo-sandbox';
import type {EpisodeDemoSandboxResetReceipt} from '@camery/ir/episode-demo-sandbox-reset';
import {createEpisodeDemoSandboxResetCommand,exportEpisodeDemoSandboxResetCommand,readEpisodeDemoSandboxResetReceipt} from './episode-demo-sandbox-reset-data.js';
import {ApiError} from '../api.js';

export function EpisodeDemoSandboxResetEditor(props:{sandbox:EpisodeDemoSandbox;disabled:boolean;onError:(message:string)=>void}){
  const {sandbox,disabled,onError}=props,[scope,setScope]=useState<'sample_project'|'media_fixtures'|'all'>('all'),[reason,setReason]=useState('仅生成后续沙箱重置接线声明，尚未请求实例或外部连接。'),[receipt,setReceipt]=useState<EpisodeDemoSandboxResetReceipt|null>(null);
  useEffect(()=>{setReceipt(null);setScope('all');},[sandbox.sourceDigest,sandbox.episode.id,sandbox.episode.version,sandbox.rendition.id,sandbox.rendition.version]);
  async function read(file:File){setReceipt(null);try{setReceipt(await readEpisodeDemoSandboxResetReceipt(file,sandbox));}catch(error){onError(error instanceof ApiError?'沙箱重置回执与当前声明不匹配或超过边界':'沙箱重置回执文件无效');}}
  function exportRequest(){try{const command=createEpisodeDemoSandboxResetCommand(sandbox,{requestKey:'sandbox-reset-'+sandbox.sourceDigest.slice(0,48),scope,reason});exportEpisodeDemoSandboxResetCommand(command);}catch(error){onError(error instanceof Error?error.message:'沙箱重置请求无效');}}
  return <section aria-label="演示沙箱重置交接"><h5>演示沙箱重置交接</h5><p>这里只保存重置意图和原回执；不会创建租户、启动实例或访问外部连接。</p><fieldset disabled={disabled}><legend>重置请求</legend><label>范围<select value={scope} onChange={event=>setScope(event.currentTarget.value as typeof scope)}><option value="sample_project">样例项目</option><option value="media_fixtures">媒体夹具</option><option value="all">全部</option></select></label><label>理由<textarea value={reason} maxLength={1000} onChange={event=>setReason(event.currentTarget.value)}/></label><button type="button" onClick={exportRequest}>导出重置请求声明</button><label>读取重置回执<input type="file" accept=".json,application/json" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void read(file);}}/></label></fieldset>{receipt&&<><p>重置回执已绑定当前沙箱：{receipt.state} · 鉴权 {receipt.authorization} · {receipt.resetAt??'未执行时间'}。</p><details><summary>重置回执正文</summary><pre>{JSON.stringify(receipt,null,2)}</pre></details></>}</section>;
}
