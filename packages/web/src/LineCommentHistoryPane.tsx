import {useEffect,useRef,useState} from 'react';
import type {LineCommentHistory} from '@camery/ir/line-comments-http';
import type {LineCommentThreadHeaderSchema} from '@camery/ir/line-comments-http';
import type {z} from 'zod';
import {ApiError,type ApiClient} from './api.js';
import './line-comment-history.css';

type Header=z.infer<typeof LineCommentThreadHeaderSchema>;
const voices={on_screen:'画内对白',inner_monologue:'内心独白',off_screen:'画外对白',narration:'旁白'} as const;
interface Props{client:ApiClient;generation:number;projectId:string;header:Header;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void}
export function LineCommentHistoryPane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.header!==props.header)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <HistorySession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function HistorySession(props:Props&{bindingCurrent:()=>boolean}){
  const[value,setValue]=useState<LineCommentHistory|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<LineCommentHistory|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(){
    if(!allowed()||controller.current!==null)return;
    const captured=latest.current,header=captured.header,abort=new AbortController();controller.current=abort;const job=++epoch.current;setBusy(true);loaded.current=null;setValue(null);setError('');
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const result=await captured.client.lineCommentHistoricalSource(captured.projectId,{threadId:header.threadId,expectedThreadRevision:header.revision,expectedSnapshotRevision:header.currentSnapshotRevision,expectedWriteVersion:header.currentWriteVersion},abort.signal);if(!current())return;
      if((Object.keys(header.anchor) as Array<keyof typeof header.anchor>).some(key=>result.anchor[key]!==header.anchor[key]))throw new ApiError('BAD_RESPONSE');loaded.current=result;setValue(result);
    }catch(problem){
      if(!current())return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      setError(code==='SOURCE_CHANGED'||code==='THREAD_CONFLICT'?'讨论或原生读取窗口已变化，请先重读讨论头，再明确读取历史原文。':code==='NOT_FOUND'?'本次未取得原锚点版本的完整历史记录；原评论锚和引用仍保留，不改用当前台词。':code==='INPUT_LIMIT'?'完整历史台词超过读取预算，未以截断文字代替。':'本次未取得可靠的原版本全文，原评论及锚点保留，请明确重试。');
      if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  function download(){
    if(!allowed()||controller.current!==null||!value||loaded.current!==value)return;
    try{const text=JSON.stringify(value)+'\n';if(new TextEncoder().encode(text).byteLength>983040)throw new ApiError('INPUT_LIMIT');const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`comment-source-${value.threadId}-line-v${value.line.version}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
    catch{setError('完整历史记录导出未完成，已读取记录仍保留，请明确重试。');}
  }
  return <section className="line-comment-history" aria-label="评论原版本台词对照"><header><p>ORIGINAL VERSION / COMMENT ANCHOR</p><h3>读这条评论当时引用的完整台词。</h3></header><p>原台词 {props.header.anchor.lineId} / v{props.header.anchor.lineVersion}。这里按服务器保存的锚查历史，不恢复正文、不修改评论或当前选区。</p><div className="line-comment-history-actions"><button type="button" disabled={!props.active||props.blocked||busy} onClick={()=>{void read();}}>明确读取锚点版本的完整原文</button>{busy&&<button type="button" onClick={cancel}>停止本次历史读取</button>}</div>{error&&<p className="line-comments-error" role="alert">{error}</p>}
    {value&&!props.blocked&&<article><p>历史记录修订 {value.recordedSnapshotRevision} · 本次读取窗口 {value.snapshotRevision} / {value.writeVersion} · 原行版本 {value.line.version}。</p><p>原声音 {voices[value.line.kind]} · 原说话人 <code>{value.line.speaker_id}</code> · 原节拍 <code>{value.line.beat_id}</code>。</p><pre className="line-comment-history-text">{value.line.text.slice(0,value.anchor.start)}<mark>{value.line.text.slice(value.anchor.start,value.anchor.end)}</mark>{value.line.text.slice(value.anchor.end)}</pre><p>标记范围为原 UTF-16 [{value.anchor.start}, {value.anchor.end})；与原 quote 完全相同，不是重新定位的相似文字。</p><h4>原 delivery</h4><pre>{value.line.delivery}</pre><p>本次只对照历史行与直接 ID；完整祖先历史未加载，不证明当前台词、人审、采用或四账状态。</p><button type="button" disabled={!props.active||props.blocked||busy} onClick={download}>导出完整历史行与原锚 JSON</button></article>}
  </section>;
}
