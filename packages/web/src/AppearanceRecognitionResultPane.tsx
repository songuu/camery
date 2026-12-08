import {useEffect,useRef,useState} from 'react';
import type {AppearanceRecognitionOutput} from '@camery/ir/appearance-recognition';
import type {AppearanceRecognitionProgress,AppearanceRecognitionResultQuery,AppearanceRecognitionResultPage} from '@camery/ir/appearance-recognition-read';
import {ApiClient,ApiError} from './api.js';
import {captureAppearanceRecognitionResult,type AppearanceRecognitionPending} from './appearance-recognition-pending.js';

interface Props{client:ApiClient;entry:AppearanceRecognitionPending;progress:AppearanceRecognitionProgress;active:boolean;reviewBlocked:boolean;onReviewOffer:()=>void}
type Quote=AppearanceRecognitionOutput['observations'][number]['evidence'][number];
type Page={epoch:number;query:AppearanceRecognitionResultQuery;value:AppearanceRecognitionResultPage;index:number;cursors:Array<string|undefined>;quote?:Quote};
const kinds={initial_description:'初始描述提议',change:'变化提议',explicit_continuation:'明确延续提议',ambiguous:'含义不明，待确认'};
const facets={clothing:'服装',hair:'发型',makeup:'妆容',accessory:'配饰',condition:'外观状态',other:'其他'};
const coverageLabels={observations_proposed:'提出观察，待人工确认',no_explicit_change_found:'模型未识别明确变化，不代表事实无变化',uncertain:'模型保留不确定'};
function message(problem:unknown){
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({NOT_FOUND:'暂未读到这份原结果或原文证据，没有从响应补建结果。',CONFLICT:'原结果摘要存在冲突，未换用其他识别结果。',BAD_RESPONSE:'此页与原任务、原结果或原文不对应，未展示该页。',INPUT_LIMIT:'完整记录超过页面上限，没有截断一条观察。',FORBIDDEN:'当前身份不能读取这份结果。',UNAUTHENTICATED:'连接已失效，请回到原身份恢复。',CANCELLED:'结果读取已取消。'} as Record<string,string>)[code]??'本次结果页尚未读到，请保留原请求后重读。';
}

/** Read-only pages of one actually saved proposal; never a review decision or a native edit. */
export function AppearanceRecognitionResultPane({client,entry,progress,active,reviewBlocked,onReviewOffer}:Props){
  const result=progress.result,key=JSON.stringify([progress.reference,result?.generatedDigest,result?.outputDigest,entry.source.digest,active]),binding=useRef({key,client,epoch:0,active});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null);
  const [busy,setBusy]=useState(false),[observations,setObservations]=useState<Page|null>(null),[coverage,setCoverage]=useState<Page|null>(null),[evidence,setEvidence]=useState<Page|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setObservations(null);setCoverage(null);setEvidence(null);setError(null);},[epoch]);
  async function load(query:AppearanceRecognitionResultQuery,cursors:Array<string|undefined>=[undefined],index=0,quote?:Quote){
    if(!result||!active||operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active)return;
    const ticket={epoch,controller:new AbortController()};operation.current=ticket;setBusy(true);setError(null);
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.client===client&&binding.current.active&&!ticket.controller.signal.aborted;
    if(query.section==='observations'){setObservations(null);setEvidence(null);}else if(query.section==='coverage')setCoverage(null);else setEvidence(null);
    try{
      const s=entry.source,raw=await client.readAppearanceRecognitionResult(s.projectKey,query,s.tenantId,s.subjectId,ticket.controller.signal),value=captureAppearanceRecognitionResult(raw,entry,progress);
      if(query.section==='evidence'&&(!quote||value.section!=='evidence'||JSON.stringify(value.quote)!==JSON.stringify(quote)))throw new ApiError('BAD_RESPONSE');
      if(!current())return;const page={epoch:ticket.epoch,query,value,cursors,index,...(quote?{quote}:{})};
      if(value.section==='observations')setObservations(page);else if(value.section==='coverage')setCoverage(page);else setEvidence(page);
    }catch(problem){if(current())setError({epoch:ticket.epoch,text:message(problem)});}finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  function first(section:'observations'|'coverage'){if(result)void load({reference:progress.reference,expectedGeneratedDigest:result.generatedDigest,section,limit:10});}
  function originalText(observationId:string,evidenceIndex:number,quote:Quote){if(result)void load({reference:progress.reference,expectedGeneratedDigest:result.generatedDigest,section:'evidence',observationId,evidenceIndex,limit:4000},[undefined],0,quote);}
  function pager(page:Page,label:string){
    const move=(cursor:string|undefined,cursors:Array<string|undefined>,index:number)=>{const {cursor:_,...query}=page.query;void load({...query,...(cursor?{cursor}:{})},cursors,index,page.quote);};
    return <nav aria-label={label}><button type="button" disabled={busy||page.index===0} onClick={()=>{const index=page.index-1;move(page.cursors[index],page.cursors.slice(0,index+1),index);}}>上一页</button><span>第 {page.index+1} 页</span><button type="button" disabled={busy||!page.value.nextCursor} onClick={()=>{const cursor=page.value.nextCursor;if(cursor)move(cursor,[...page.cursors,cursor],page.index+1);}}>下一页</button></nav>;
  }
  const observationPage=active&&observations?.epoch===epoch?observations:null,coveragePage=active&&coverage?.epoch===epoch?coverage:null,evidencePage=active&&evidence?.epoch===epoch?evidence:null;
  const rows=observationPage?.value.section==='observations'?observationPage.value:null,scenes=coveragePage?.value.section==='coverage'?coveragePage.value:null,text=evidencePage?.value.section==='evidence'?evidencePage.value:null;
  if(!result)return null;
  const reviewReady=progress.task.status==='succeeded'&&progress.task.workflowResult==='awaiting_review'&&Object.values(progress.steps).every(state=>state==='completed');
  return <section className="appearance-recognition-results" aria-label="原识别观察与逐字证据"><h3>逐项查看已保存的待审结果</h3><p>观察 {result.observationCount} 项 · 覆盖 {result.sceneCoverageCount} 场。模型提议仍需人工确认，当前审阅决定和正式采用尚未读取。</p><div className="appearance-timeline-actions"><button type="button" disabled={!active||busy} onClick={()=>first('observations')}>读取观察第一页</button><button type="button" disabled={!active||busy} onClick={()=>first('coverage')}>读取逐场覆盖第一页</button><button type="button" disabled={!active||busy||reviewBlocked||!reviewReady} onClick={()=>{if(!active||busy||reviewBlocked||!reviewReady||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active)return;onReviewOffer();}}>读取完整原结果并开始人工审阅</button></div>{!reviewReady&&<p>原工作流尚未完整结束；请先处理原日志尾部，再开始保存人审。</p>}
    {rows&&observationPage&&<section aria-label="原模型观察"><h4>原模型观察 · 共 {rows.total} 项</h4>{rows.items.map(row=><article key={row.id}><h5>{entry.source.context.scenes.find(scene=>scene.id===row.sceneId)?.label} · {kinds[row.kind]}</h5><p>{row.facets.map(value=>facets[value]).join('、')}</p><p>{row.summary}</p><dl><dt>变化前</dt><dd>{row.before??'模型未明确提供'}</dd><dt>变化后</dt><dd>{row.after??'模型未明确提供'}</dd></dl><ol>{row.evidence.map((quote,index)=><li key={index}><blockquote>{quote.quote}</blockquote><button type="button" disabled={busy} onClick={()=>originalText(row.id,index,quote)}>读取此证据的原文块</button></li>)}</ol></article>)}{rows.items.length===0&&<p>本份已保存结果没有提出观察，不据此推断原文没有变化。</p>}{pager(observationPage,'原识别观察分页')}</section>}
    {scenes&&coveragePage&&<section aria-label="原模型逐场覆盖"><h4>原模型逐场覆盖 · 共 {scenes.total} 场</h4><ol>{scenes.items.map(row=><li key={row.sceneId}><strong>{row.scene.sequence}. {row.scene.label}</strong><p>{coverageLabels[row.status]} · 关联观察 {row.observationIds.length} 项。</p>{row.observationIds.length>0&&<details><summary>原观察标识</summary><p>{row.observationIds.join('、')}</p></details>}</li>)}</ol>{pager(coveragePage,'原识别逐场覆盖分页')}</section>}
    {text&&evidencePage&&<section aria-label="识别证据完整原文块"><h4>{text.block.scene.label} · 原文块</h4><blockquote>{text.quote.quote}</blockquote><p>引用位置 {text.quote.start}–{text.quote.end}；当前原文片段 {text.start}–{text.end} / {text.total}（UTF-16 位置）。原字段 {text.block.source.field} · v{text.block.source.version}。{text.block.lineKind&&` 台词类型 ${text.block.lineKind}。`}</p><pre>{text.text}</pre>{pager(evidencePage,'原文块分页')}<p>原文块从开头按页读取，引用的完整句子单独保留；分页不改变原文位置。</p></section>}
    {busy&&<p role="status">正在读取这份原结果的完整分页…</p>}{active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}
    <details><summary>固定结果与模型声明</summary><p>结果摘要 <code>{result.generatedDigest}</code></p><p>输出摘要 <code>{result.outputDigest}</code></p>{(rows??scenes??text)&&<p>模型 {(rows??scenes??text)!.model.modelIdentity} · {(rows??scenes??text)!.model.evidence==='synthetic_replay'?'合成回放':'模型调用'}。</p>}</details>
  </section>;
}
