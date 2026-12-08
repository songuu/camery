import {useEffect,useRef,useState} from 'react';
import {ApiError,type ApiClient} from './api.js';
import {downloadLineCommentRecord,readLineCommentExport,type LineCommentExportHeader,type LineCommentExportRecord} from './line-comment-record-export.js';
import './line-comment-export.css';

interface Props{client:ApiClient;generation:number;projectId:string;tenantId:string;subjectId:string;header:LineCommentExportHeader;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void}
export function LineCommentExportPane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.tenantId!==props.tenantId||previous.subjectId!==props.subjectId||previous.header!==props.header)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <ExportSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function ExportSession(props:Props&{bindingCurrent:()=>boolean}){
  const [record,setRecord]=useState<LineCommentExportRecord|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState({comments:0,events:0});
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<LineCommentExportRecord|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current){setBusy(false);setProgress({comments:0,events:0});}};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(){
    if(!allowed()||controller.current!==null)return;
    const captured=latest.current,abort=new AbortController(),job=++epoch.current;controller.current=abort;setBusy(true);setError('');loaded.current=null;setRecord(null);setProgress({comments:0,events:0});
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const result=await readLineCommentExport(captured.client,{tenantId:captured.tenantId,projectKey:captured.projectId,subjectId:captured.subjectId},captured.header,abort.signal,current,(comments,events)=>{if(current())setProgress({comments,events});});
      if(!current()||!result)return;loaded.current=result;setRecord(result);
    }catch(problem){if(!current())return;const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      setError(['THREAD_CONFLICT','CONFLICT','THREAD_RESOLVED'].includes(code)?'讨论修订已变化。整份读取已放弃，请重读讨论头后重新读取，不拼接新旧消息。':code==='INPUT_LIMIT'?'完整副本超过文件预算，未生成截断文件。':'未取得完整可靠的讨论副本；部分读取不开放导出，请明确重试。');
      if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  function download(format:'json'|'text'){
    if(!allowed()||controller.current!==null||!record||loaded.current!==record)return;
    try{downloadLineCommentRecord(record,format);setError('');}
    catch(problem){setError(problem instanceof ApiError&&problem.code==='INPUT_LIMIT'?'完整文件超过 8 MiB，未截断正文；可以另选 JSON 格式。':'完整副本导出未完成，已读记录仍保留，请明确重试。');}
  }
  return <section className="line-comment-export" aria-label="完整讨论记录导出"><header><p>DISCUSSION RECORD / FIXED REVISION</p><h3>把这一修订的完整讨论带走。</h3></header><p>明确读取原讨论 <code>{props.header.threadId}</code> 修订 {props.header.revision} 的全部 {props.header.commentCount} 条评论与 {props.header.eventCount} 条状态事件，再导出完整副本。读取独立于当前消息页，不改变回复、理由或原锚点。</p><div className="line-comment-export-actions"><button type="button" disabled={!props.active||props.blocked||busy} onClick={()=>{void read();}}>读取此修订的全部讨论记录</button>{busy&&<button type="button" onClick={cancel}>停止本次整份读取</button>}</div>{busy&&<p role="status" aria-live="polite">已收到评论 {progress.comments}/{props.header.commentCount} · 状态事件 {progress.events}/{props.header.eventCount}；尚未完成，不能导出。</p>}{error&&<p className="line-comments-error" role="alert">{error}</p>}{record&&!props.blocked&&<div className="line-comment-export-ready"><strong>完整记录已取得 · 修订 {record.header.revision}</strong><p>{record.comments.length} 条完整评论 · {record.events.length} 条完整事件与理由。后续讨论可能变化，这份副本仍只描述原修订。</p><div className="line-comment-export-actions"><button type="button" disabled={!props.active||props.blocked||busy} onClick={()=>download('json')}>导出完整 JSON</button><button type="button" disabled={!props.active||props.blocked||busy} onClick={()=>download('text')}>导出可读 TXT</button></div></div>}<p className="line-comment-export-boundary">文件包含完整原锚及引用，不含历史／当前台词全文、未提交表单或待确认命令；讨论副本不作为正文定稿、人审通过或保存成功的回执。</p></section>;
}
