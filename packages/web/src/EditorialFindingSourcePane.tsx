import {useEffect,useRef,useState} from 'react';
import type {EditorialHeader,EditorialPage,EditorialPageQuery,EditorialFindingSourcePage} from '@camery/ir/editorial-review';
import type {QualityFinding} from '@camery/script/quality/contracts';
import {ApiError,type ApiClient} from './api.js';
import './editorial-finding-source.css';

interface Props{client:ApiClient;generation:number;projectId:string;tenantId:string;report:EditorialHeader;page:EditorialPage;query:EditorialPageQuery;row:EditorialPage['items'][number];finding:QualityFinding;evidenceIndex:number;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onStale:()=>void}
interface Cursor{token:string|undefined;start:number}
interface View{page:EditorialFindingSourcePage;trail:Cursor[];index:number}
export function EditorialFindingSourcePane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.tenantId!==props.tenantId||previous.report!==props.report||previous.page!==props.page||previous.query!==props.query||previous.row!==props.row||previous.finding!==props.finding||previous.evidenceIndex!==props.evidenceIndex)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <FindingSourceSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function FindingSourceSession(props:Props&{bindingCurrent:()=>boolean}){
  const[view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<View|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(mode:'focus'|'start',cursor?:Cursor,trail:Cursor[]=[],index=0,previous?:View){
    if(!allowed()||controller.current!==null||previous&&loaded.current!==previous)return;
    const captured=latest.current,abort=new AbortController(),job=++epoch.current;controller.current=abort;setBusy(true);setError('');
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const q=captured.query,section=q.section,evidence=captured.finding.evidence[captured.evidenceIndex];
      if((section!=='structural'&&section!=='configured'&&section!=='findings')||q.kind!=='quality'||q.cycle===undefined||!evidence||evidence.quote===null||!captured.page.items.includes(captured.row)||captured.report.reportDigest!==q.expectedReportDigest||captured.page.reportDigest!==q.expectedReportDigest)throw new ApiError('INVALID_REQUEST');
      const page=await captured.client.editorialFindingSource(captured.projectId,{kind:'quality',runId:q.runId,expectedRunDigest:captured.report.runDigest,expectedReportDigest:q.expectedReportDigest,section,cycle:q.cycle,...(q.phase?{phase:q.phase}:{}),...(q.batchIndex!==undefined?{batchIndex:q.batchIndex}:{}),index:captured.row.index,expectedDigest:captured.row.record.digest,expectedSliceDigest:captured.page.sliceDigest,expectedSourceDigest:captured.finding.sourceDigest,findingId:captured.finding.id,evidenceIndex:captured.evidenceIndex,mode,limit:12000,...(cursor?.token?{cursor:cursor.token}:{})},captured.tenantId,abort.signal);if(!current())return;
      if(page.evidence.path!==evidence.path||page.evidence.start!==evidence.start||page.evidence.end!==evidence.end||page.evidence.quote!==evidence.quote||page.objectId!==captured.finding.issue.objectId||page.findingPhase!==captured.finding.phase||cursor&&page.start!==cursor.start||previous&&page.total!==previous.page.total)throw new ApiError('BAD_RESPONSE');
      const positions=cursor?trail:[{token:undefined,start:page.start}];if(page.nextCursor!==null&&positions.slice(0,index+1).some(item=>item.token===page.nextCursor))throw new ApiError('BAD_RESPONSE');
      const next={page,trail:positions,index};loaded.current=next;setView(next);
    }catch(problem){
      if(!current())return;loaded.current=null;setView(null);const code=problem instanceof ApiError?problem.code:'UNKNOWN',stale=['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','BAD_RESPONSE'].includes(code);
      setError(stale?'原报告窗口或引用绑定已变化，请重读报告及完整问题后再定位。':code==='NOT_FOUND'?'原材料中没有可读取的对应文本字段；保留原引用，不用当前稿件替代。':'本次未取得可靠的历史原文片段，请明确重试。');
      if(stale)latest.current.onStale();if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  const page=view?.page,quoted=!!page&&page.evidence.start>=page.start&&page.evidence.end<=page.end,disabled=!props.active||props.blocked||busy;
  if(props.finding.evidence[props.evidenceIndex]?.quote==null)return null;
  return <section className="editorial-finding-source" aria-label="原审阅材料引用定位"><div className="editorial-finding-source-actions"><button type="button" disabled={disabled} onClick={()=>{void read('focus');}}>在原审阅材料中定位此引用</button><button type="button" disabled={disabled} onClick={()=>{void read('start');}}>从原字段开头阅读</button>{busy&&<button type="button" onClick={cancel}>停止本次定位</button>}</div>{error&&<p role="alert">{error}</p>}
    {page&&!props.blocked&&<><p>{page.evidence.path} · 原材料 UTF-16 [{page.start}, {page.end}) / {page.total}</p><pre>{quoted?<>{page.text.slice(0,page.evidence.start-page.start)}<mark>{page.text.slice(page.evidence.start-page.start,page.evidence.end-page.start)}</mark>{page.text.slice(page.evidence.end-page.start)}</>:page.text}</pre><p>{page.start===0&&page.end===page.total?'本段包含这一原字段的完整文字。':'这里只是原字段的当前分段，不代表完整原稿。'}{!quoted&&'本段未包含完整引用范围，未将其他文字标记为引用。'} 材料属于原报告的历史来源，不证明当前正式版本一致。</p>{view&&<nav aria-label="原审阅字段分页"><button type="button" disabled={disabled||view.index===0} onClick={()=>{const index=view.index-1,cursor=view.trail[index];if(cursor)void read(page.mode,cursor,view.trail,index,view);}}>上一段</button><span>本次阅读第 {view.index+1} 段</span><button type="button" disabled={disabled||page.nextCursor===null} onClick={()=>{if(page.nextCursor){const cursor={token:page.nextCursor,start:page.end};void read(page.mode,cursor,[...view.trail.slice(0,view.index+1),cursor],view.index+1,view);}}}>下一段</button></nav>}</>}
  </section>;
}
