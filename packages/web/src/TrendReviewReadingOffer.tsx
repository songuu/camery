import {useEffect,useRef,useState} from 'react';
import type {TrendReviewExport} from '@camery/ir/trend-review-files';
import {ApiError} from './api.js';
import {readTrendReviewReadingHandoff,type TrendReviewReadingOwner} from './trend-review-reading-handoff.js';
import type {TrendReviewReadingNavigation} from './trend-review-navigation.js';
import './trend-review-reading-styles.css';

interface Props{incoming:TrendReviewReadingNavigation;owner:TrendReviewReadingOwner;active:boolean;getReadingRevision:()=>number;onOpen:(bundle:TrendReviewExport,revision:number)=>boolean;onDismiss:()=>void}
/** Preview first. The local reading book can change independently while the complete archive is being decoded. */
export function TrendReviewReadingOffer({incoming,owner,active,getReadingRevision,onOpen,onDismiss}:Props){
  const alive=useRef(true),epoch=useRef(0),controller=useRef<AbortController|null>(null),binding=useRef({incoming,ownerKey:JSON.stringify(owner),active,serial:0});
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const ownerKey=JSON.stringify(owner);
  if(binding.current.incoming!==incoming||binding.current.ownerKey!==ownerKey||binding.current.active!==active){controller.current?.abort();controller.current=null;epoch.current++;binding.current={incoming,ownerKey,active,serial:binding.current.serial+1};}
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();},[active]);
  async function open(){
    if(!alive.current||!binding.current.active||controller.current)return;
    const serial=binding.current.serial,job=++epoch.current,abort=new AbortController(),revision=getReadingRevision();controller.current=abort;setBusy(true);setError('');
    const current=()=>alive.current&&binding.current.active&&binding.current.serial===serial&&binding.current.incoming===incoming&&binding.current.ownerKey===ownerKey&&epoch.current===job&&controller.current===abort&&!abort.signal.aborted;
    try{
      const bundle=await readTrendReviewReadingHandoff(incoming,owner,abort.signal,current);if(!current())return;
      if(!onOpen(bundle,revision))setError('当前阅读本或备注已变化，未替换。请保留已有札记后重新选择打开。');
    }catch(problem){if(current()&&!(problem instanceof ApiError&&problem.code==='CANCELLED'))setError(problem instanceof ApiError&&problem.code==='HASH_FAILED'?'完整报告摘要暂不可用，原阅读本与札记保留。':'归档身份、完整报告或摘要不一致，原阅读本与札记保留。');}
    finally{if(current()){controller.current=null;setBusy(false);}}
  }
  const {header}=incoming;
  return <section className="review-incoming" aria-label="待带入的真实趋势归档"><div><p>FROM YOUR ARCHIVE / LOCAL READING</p><h2>这份原归档，继续写札记。</h2><span>{header.taskId} · {incoming.blob.size.toLocaleString()} bytes</span></div><dl><div><dt>报告</dt><dd><code>{header.reportId}</code></dd></div><div><dt>原选区</dt><dd>{header.source.selector.field} · UTF-16 [{header.source.range.start}, {header.source.range.end})</dd></div><div><dt>原分析截止</dt><dd>{header.analysis.asOf}</dd></div></dl><p>打开后将替换本页阅读本及未导出的备注，可先导出当前札记。归档保留生成时的来源状态，人工决定仍待处理。</p><div className="review-incoming-actions"><button type="button" disabled={!active||busy} onClick={()=>{void open();}}>打开这份原归档并替换本页札记</button><button type="button" disabled={!active} onClick={()=>{cancel();onDismiss();}}>保留当前阅读本，收起此项</button>{busy&&<button type="button" onClick={cancel}>停止本次带入</button>}</div>{busy&&<p role="status">正在读取完整报告并核对原摘要，尚未替换札记…</p>}{error&&<p className="review-error" role="alert">{error}</p>}</section>;
}
