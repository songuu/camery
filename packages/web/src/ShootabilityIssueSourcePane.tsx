import {useEffect,useRef,useState} from 'react';
import type {ShootabilityIssue,ShootabilityIssueSourcePage,ShootabilityReport} from '@camery/ir/shootability';
import {ApiError,type ApiClient} from './api.js';
import './shootability-issue-source.css';

interface Props{client:ApiClient;generation:number;projectId:string;report:ShootabilityReport;issue:ShootabilityIssue;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onStale:()=>void}
interface Cursor{token:string|undefined;start:number}
interface View{page:ShootabilityIssueSourcePage;trail:Cursor[];index:number}
function sameIssue(left:ShootabilityIssue,right:ShootabilityIssue){return left.id===right.id&&left.category===right.category&&left.severity===right.severity&&left.object.collection===right.object.collection&&left.object.id===right.object.id&&left.object.version===right.object.version&&left.path===right.path&&left.start===right.start&&left.end===right.end&&left.quote===right.quote&&left.problem===right.problem&&left.audienceImpact===right.audienceImpact&&left.suggestion===right.suggestion;}

export function ShootabilityIssueSourcePane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.report!==props.report||previous.issue!==props.issue)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <SourceSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function SourceSession(props:Props&{bindingCurrent:()=>boolean}){
  const[view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<View|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(mode:'focus'|'start',cursor?:Cursor,trail:Cursor[]=[],index=0,previous?:View){
    if(!allowed()||controller.current!==null||previous&&loaded.current!==previous)return;
    const captured=latest.current,source=captured.report.source,abort=new AbortController();controller.current=abort;const job=++epoch.current;setBusy(true);setError('');
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const page=await captured.client.shootabilityIssueSource(captured.projectId,{nativeProjectId:source.projectId,packageId:source.packageId,expectedSnapshotRevision:source.snapshotRevision,expectedWriteVersion:source.writeVersion,...(captured.report.scope.kind==='episode'?{episodeId:captured.report.scope.episodeId}:{}),issueId:captured.issue.id,mode,limit:4000,...(cursor?.token?{cursor:cursor.token}:{})},abort.signal);if(!current())return;
      if(!sameIssue(page.issue,captured.issue)||page.source.schemaVersion!==source.schemaVersion||cursor&&page.start!==cursor.start||previous&&page.total!==previous.page.total)throw new ApiError('BAD_RESPONSE');
      const positions=cursor?trail:[{token:undefined,start:page.start}];if(page.nextCursor!==null&&positions.slice(0,index+1).some(value=>value.token===page.nextCursor))throw new ApiError('BAD_RESPONSE');
      const next={page,trail:positions,index};loaded.current=next;setView(next);
    }catch(problem){
      if(!current())return;loaded.current=null;setView(null);const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      setError(['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','BAD_RESPONSE'].includes(code)?'正式来源或线索绑定已变化，请刷新画像后重新定位。':'本次未取得可靠的原文分段；未以引用或截断正文代替，请明确重试。');
      if(['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','BAD_RESPONSE'].includes(code))latest.current.onStale();
      if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  const page=view?.page,anchorVisible=!!page&&page.issue.start>=page.start&&page.issue.end<=page.end,disabled=!props.active||props.blocked||busy;
  return <section className="shoot-issue-source" aria-label="复杂度线索原文分段"><div className="shoot-issue-source-actions"><button type="button" disabled={disabled} onClick={()=>{void read('focus');}}>按原版本定位这条线索</button><button type="button" disabled={disabled} onClick={()=>{void read('start');}}>从原字段开头阅读</button>{busy&&<button type="button" onClick={cancel}>停止本次原文读取</button>}</div>{error&&<p role="alert">{error}</p>}
    {page&&!props.blocked&&<><p>Scene {page.issue.object.id} / v{page.issue.object.version} · {page.field==='title'?'场景标题':'场景正文'} · UTF-16 [{page.start}, {page.end}) / {page.total}。</p><pre>{anchorVisible?<>{page.text.slice(0,page.issue.start-page.start)}<mark>{page.text.slice(page.issue.start-page.start,page.issue.end-page.start)}</mark>{page.text.slice(page.issue.end-page.start)}</>:page.text}</pre><p>{page.start===0&&page.end===page.total?'这一响应包含该字段的完整原文。':'当前只展示原字段的这一段；定位片段不代表完整场景。'}{!anchorVisible&&'当前段不包含完整线索范围，未在其他文字上重新标记。'}</p>
      {view&&<nav aria-label="复杂度线索原字段分页"><button type="button" disabled={disabled||view.index===0} onClick={()=>{const index=view.index-1,cursor=view.trail[index];if(cursor)void read(page.mode,cursor,view.trail,index,view);}}>上一段</button><span>本次阅读第 {view.index+1} 段</span><button type="button" disabled={disabled||page.nextCursor===null} onClick={()=>{if(page.nextCursor){const cursor={token:page.nextCursor,start:page.end};void read(page.mode,cursor,[...view.trail.slice(0,view.index+1),cursor],view.index+1,view);}}}>下一段</button></nav>}
    </>}
  </section>;
}
