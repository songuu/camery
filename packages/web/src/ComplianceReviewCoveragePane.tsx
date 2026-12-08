import {useEffect,useRef,useState} from 'react';
import type {EditorialHeader} from '@camery/ir/editorial-review';
import type {EditorialComplianceCoverageItem,EditorialComplianceCoveragePage} from '@camery/ir/editorial-compliance-coverage';
import type {ComplianceNativeSourceResult} from '@camery/ir/compliance-launch';
import {editorialSourceVersion} from './editorial-source-runs.js';
import {ApiError,type ApiClient} from './api.js';
import './compliance-review-coverage.css';

export interface ComplianceCoverageRecordPick{target:EditorialComplianceCoverageItem['target'];valueDigest:string|null}
interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;header:EditorialHeader;available:boolean;active:boolean;blocked:boolean;nativeMode?:boolean;onFailure:(problem:unknown)=>void;onStale:(message:string)=>void;onOpenRecord:(entry:ComplianceCoverageRecordPick)=>void}
interface Position{token:string|undefined;start:number}
interface View{page:EditorialComplianceCoveragePage;trail:Position[];index:number;nativeReference:ComplianceNativeSourceResult|null}
function nativeReady(header:EditorialHeader):boolean{const source=header.sources[0];return header.kind==='compliance'&&header.sources.length===1&&source?.variant==='reviewed'&&source.currentness==='current'&&source.nativeOrigin?.episodeId!==undefined&&source.recordSelection?.kind==='screenplay'&&source.recordSelection.variant==='reviewed';}
export function ComplianceReviewCoveragePane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.expectedTenantId!==props.expectedTenantId||previous.expectedUserId!==props.expectedUserId||previous.header!==props.header||previous.nativeMode!==props.nativeMode)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <CoverageSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function CoverageSession(props:Props&{bindingCurrent:()=>boolean}){
  const[view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<View|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.available&&latest.current.bindingCurrent()&&(!latest.current.nativeMode||nativeReady(latest.current.header));
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked||!props.available)cancel();},[props.active,props.blocked,props.available]);
  async function read(position?:Position,trail:Position[]=[],index=0,previous?:View){
    if(!allowed()||controller.current!==null||previous&&loaded.current!==previous)return;
    const captured=latest.current,abort=new AbortController(),job=++epoch.current;controller.current=abort;setBusy(true);setError('');const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const source=captured.header.sources,coverage=captured.header.coverage.filter(item=>item.phase==='compliance');if(captured.header.kind!=='compliance'||source.length!==1||coverage.length!==1)throw new ApiError('BAD_RESPONSE');
      const query={runId:captured.header.runId,expectedRunDigest:captured.header.runDigest,expectedReportDigest:captured.header.reportDigest,limit:20,...(position?.token?{cursor:position.token}:{})};let page:EditorialComplianceCoveragePage,nativeReference:ComplianceNativeSourceResult|null=null;
      if(captured.nativeMode){
        const original=source[0]!,origin=original.nativeOrigin;if(!origin?.episodeId)throw new ApiError('INVALID_REQUEST');
        const result=await captured.client.editorialNativeComplianceReviewCoverage(captured.projectId,{...query,nativeProjectId:origin.target.projectId,episodeId:origin.episodeId,scriptChangeId:origin.changeId,expectedScriptDigest:origin.receiptDigest},captured.expectedTenantId,captured.expectedUserId,abort.signal);if(!current())return;
        if(editorialSourceVersion(original,result.nativeReference)!=='matched')throw new ApiError('BAD_RESPONSE');page=result;nativeReference=result.nativeReference;
      }else page=await captured.client.editorialComplianceReviewCoverage(captured.projectId,query,captured.expectedTenantId,captured.expectedUserId,abort.signal);
      if(!current())return;
      if(page.sourceDigest!==source[0]!.digest||page.totalTargets!==coverage[0]!.expectedBatches+1||page.start!==(position?.start??0)||previous&&page.totalTargets!==previous.page.totalTargets)throw new ApiError('BAD_RESPONSE');
      const positions=position?trail:[{token:undefined,start:0}];if(page.nextCursor!==null&&positions.slice(0,index+1).some(item=>item.token===page.nextCursor))throw new ApiError('BAD_RESPONSE');
      const next={page,trail:positions,index,nativeReference};loaded.current=next;setView(next);
    }catch(problem){if(!current())return;const code=problem instanceof ApiError?problem.code:'UNKNOWN',stale=['CONFLICT','BAD_RESPONSE','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'].includes(code),message=stale?'报告或原结果窗口已变化，请明确重读原报告再查看处置覆盖。':'本页读取未完成，不能据此认定没有结果或没有人工处置。请明确重试。';setError(message);if(stale){loaded.current=null;setView(null);latest.current.onStale(message);}if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  function open(value:View,item:EditorialComplianceCoverageItem,review:boolean){
    if(!allowed()||controller.current!==null||loaded.current!==value||!value.page.items.includes(item)||item.resultStatus!=='recorded'||review&&!item.review)return;
    latest.current.onOpenRecord({target:item.target,valueDigest:review?item.review!.valueDigest:null});
  }
  const disabled=!props.active||props.blocked||busy||!props.available||!!props.nativeMode&&!nativeReady(props.header);
  if(props.header.kind!=='compliance')return null;
  return <section className="compliance-review-coverage" aria-label={props.nativeMode?'当前正式剧本预审处置覆盖':'合规人工处置覆盖'}><header><p>PRECHECK / HUMAN RECORDS</p><h2>{props.nativeMode?'当前正式剧本，有哪些已存预审处置。':'哪些原结果，已经有人留下处置。'}</h2></header>{props.nativeMode&&<><p>每一页另核原生采用及同一已审稿，展示实际预审结果和人工处置。本页观察不会作为完整覆盖或法律放行的证明。</p>{!nativeReady(props.header)&&<p>须载入完整原生来源信息，保持已审变体和来源当前，才能读取；普通写作来源不能升级为原生证明。</p>}</>}<p>字面规则与每个模型批次各是一项处置目标。每次最多读取 20 项，只展示实际记录；零发现、结果未入库和缺人审是不同状态，不推定原任务未执行或法律通过。</p>{!props.available&&<p>处置覆盖读取尚未接入，原记录仍可从报告分区独立阅读。</p>}<div className="compliance-coverage-actions"><button type="button" disabled={disabled} onClick={()=>{void read();}}>{props.nativeMode?'读取当前正式剧本的处置覆盖第一页':'明确读取处置覆盖第一页'}</button>{busy&&<button type="button" onClick={cancel}>停止本页读取</button>}</div>{error&&<p role="alert">{error}</p>}
    {view&&!props.blocked&&(!props.nativeMode||props.available&&nativeReady(props.header))&&<>{view.nativeReference&&<aside><p>本页已重放分集 {view.nativeReference.episodeId} 的采用引用 · 原生变更 {view.nativeReference.scriptChangeId}。有效性仅为本页读取观察，后续操作仍须重新读取条件。</p><details><summary>本页完整原生来源引用</summary><pre>{JSON.stringify(view.nativeReference,null,2)}</pre></details></aside>}<p>目标第 {view.page.start+1}–{view.page.end} 项 / 共 {view.page.totalTargets} 项。本页已存处置 {view.page.items.filter(item=>item.review!==null).length} 项；这些是分次读取观察，不是全项目人审完成证明。</p><ol start={view.page.start+1}>{view.page.items.map(item=><li key={item.position}><h3>{item.target.kind==='literal'?'字面规则':`模型批次 ${item.target.index}（0-based）`}</h3>{item.resultStatus==='not_recorded'?<p>本次未读到已入库的原分类结果，发现数未知；不据此判定原调用未发生。</p>:<p>原结果已有记录 · 原发现 {item.findingCount} 条。{item.findingCount===0&&'零发现仍不能替代显式人工处置。'}</p>}{item.review?<><p>已存处置 · 确认 {item.review.confirmed} / 驳回 {item.review.dismissed} / 需专家 {item.review.needsExpert}；需专家不表示问题已解决。</p><p>实际 actor {item.review.actorId} · 原记录 {item.review.at}</p><details><summary>原结果与处置摘要</summary><p>resultDigest {item.resultDigest}<br/>reviewDigest {item.review.digest}<br/>完整记录 SHA {item.review.valueDigest} · {item.review.byteLength} UTF-8 bytes</p></details></>:item.resultStatus==='recorded'?<p>本次没有读到已存人工处置记录，未伪造已审状态。</p>:null}<div className="compliance-coverage-actions"><button type="button" disabled={disabled||item.resultStatus!=='recorded'} onClick={()=>open(view,item,false)}>带入原发现分区（不读取）</button><button type="button" disabled={disabled||!item.review} onClick={()=>open(view,item,true)}>带入这条已存人审记录（不读取）</button></div></li>)}</ol><nav aria-label="合规处置覆盖分页"><button type="button" disabled={disabled||view.index===0} onClick={()=>{const index=view.index-1,position=view.trail[index];if(position)void read(position,view.trail,index,view);}}>上一页</button><span>第 {view.index+1} 页</span><button type="button" disabled={disabled} onClick={()=>{const position=view.trail[view.index];if(position)void read(position,view.trail,view.index,view);}}>重读本页</button><button type="button" disabled={disabled||view.page.nextCursor===null} onClick={()=>{if(view.page.nextCursor){const position={token:view.page.nextCursor,start:view.page.end};void read(position,[...view.trail.slice(0,view.index+1),position],view.index+1,view);}}}>下一页</button></nav></>}
  </section>;
}
