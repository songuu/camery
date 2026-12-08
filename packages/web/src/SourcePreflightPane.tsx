import {useEffect,useRef,useState} from 'react';
import {SourcePreflightQuerySchema,type SourcePage,type SourceWindow,type SourcePreflightV1} from '@camery/ingest/contracts';
import {ApiError,type ApiClient} from './api.js';
import {unitNames,sourcePreflightIssueMessage} from './source-labels.js';
import {SourcePreflightIssuesPane} from './SourcePreflightIssuesPane.js';
import {SourceSearchPane} from './SourceSearchPane.js';
import './source-preflight.css';

interface Props {client:ApiClient;projectId:string;page:SourcePage;active:boolean;blocked:boolean;onNavigate:(offset:number,pin:SourceWindow)=>void;onContinue:(value:SourcePreflightV1)=>void;onFailure:(problem:unknown)=>void}
const reasonLabels={MODULE_UNAVAILABLE:'此项目尚未配置可启动的故事档案提取入口。',TASK_PERMISSION_REQUIRED:'当前账号缺少项目任务权限。',RANGE_NOT_SUPPORTED:'当前故事档案提取仅接受整篇来源，不支持这个局部范围。'};

/** Selection is window-local intent; only an explicit request reads the stored source. */
export function SourcePreflightPane({client,projectId,page,active,blocked,onNavigate,onContinue,onFailure}:Props){
  const[text,setText]=useState(`1-${page.unitCount}`),[view,setView]=useState<SourcePreflightV1|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(active),epoch=useRef(0),controller=useRef<AbortController|null>(null);visible.current=active;
  const cancel=()=>{controller.current?.abort();epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();},[active]);
  const change=(value:string)=>{cancel();setText(value);setView(null);setError('');};
  const inspect=async()=>{
    if(!visible.current||blocked||busy)return;
    cancel();setView(null);setError('');
    const lines=text.split(/\r\n|\r|\n/).map(line=>line.trim()).filter(Boolean);
    const ordinalRanges=[];
    if(!lines.length||lines.length>128){setError('请填写 1 至 128 段范围，每行一段。');return;}
    for(const line of lines){
      const match=/^([1-9][0-9]{0,5})(?:\s*-\s*([1-9][0-9]{0,5}))?$/.exec(line);
      if(!match){setError('范围格式为 1-10 或单个编号 3，每行一段，按顺序填写且不重叠。');return;}
      ordinalRanges.push({startOrdinal:Number(match[1])-1,endOrdinal:Number(match[2]??match[1])});
    }
    const parsed=SourcePreflightQuerySchema.safeParse({kind:page.kind,expectedRevision:page.revision,expectedSourceDigest:page.sourceDigest,ordinalRanges});
    if(!parsed.success||ordinalRanges.some(range=>range.endOrdinal>page.unitCount)){setError('范围须按顺序、不重叠，且位于当前来源单元编号内。');return;}
    const job=epoch.current,abort=new AbortController();controller.current=abort;setBusy(true);
    const current=()=>alive.current&&visible.current&&!abort.signal.aborted&&epoch.current===job;
    try{const value=await client.sourcePreflight(projectId,page.documentId,parsed.data,abort.signal);if(current())setView(value);}
    catch(problem){if(current()){setView(null);setError(problem instanceof ApiError?`范围预检未完成（${problem.code}）。来源已变化时，请重新打开来源后再选择范围。`:'范围预检未完成，请稍后重试。');if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))onFailure(problem);}}
    finally{if(current())setBusy(false);}
  };
  const disabled=busy||blocked||!active,pin={expectedRevision:page.revision,expectedSourceDigest:page.sourceDigest};
  return <section className="source-preflight" aria-labelledby="source-preflight-title">
    <div className="source-preflight-heading"><div><p className="eyebrow">CHOOSE WHAT COMES NEXT</p><h3 id="source-preflight-title">选择来源范围</h3></div><span>修订 {page.revision}</span></div>
    <p>按结构单元编号选择，每行一段，例如 1-10 或 13。编号从 1 开始，包含起止单元；可在完整来源目录中查看编号。</p>
    <label htmlFor="source-preflight-ranges">单元范围 · 共 {page.unitCount.toLocaleString('zh-CN')} 个单元</label>
    <textarea id="source-preflight-ranges" rows={3} maxLength={8192} value={text} disabled={disabled} onChange={event=>change(event.target.value)} spellCheck={false}/>
    <div className="source-preflight-actions"><button type="button" className="button subtle" disabled={disabled} onClick={()=>change(`1-${page.unitCount}`)}>选择整篇</button><button type="button" className="button subtle" disabled={disabled} onClick={()=>{void inspect();}}>{busy?'正在读取范围…':'读取范围与下一步条件'}</button></div>
    <p className="source-preflight-note">只读预检，不保存选区、不改变已读位置，也不启动提取或模型。</p>
    {error&&<p role="alert">{error}</p>}
    {view&&<div className="source-preflight-result">
      <h4>已读取所选来源</h4><p>{view.counts.selectedUnits.toLocaleString('zh-CN')} / {view.sourceRef.unitCount.toLocaleString('zh-CN')} 个单元 · {view.counts.selectedCharacters.toLocaleString('zh-CN')} 个 UTF-16 字符。识别结果尚未完成内容审阅。</p>
      <div className="source-preflight-counts">{view.counts.byKind.map(item=><span key={item.kind}>{unitNames[item.kind]} <strong>{item.count.toLocaleString('zh-CN')}</strong></span>)}</div>
      <details><summary>所选原文范围 · {view.selectedRanges.length} 段</summary><ol>{view.selectedRanges.map(range=><li key={range.startOrdinal}>单元 {range.startOrdinal+1}–{range.endOrdinal} · UTF-16 [{range.start}, {range.end}) <button type="button" disabled={disabled} onClick={()=>onNavigate(range.start,pin)}>定位开头</button></li>)}</ol></details>
      <SourceSearchPane client={client} projectId={projectId} view={view} active={active} blocked={disabled} onNavigate={onNavigate} onFailure={onFailure}/>
      <details><summary>结构化问题 · {view.issueCount.toLocaleString('zh-CN')}{view.issuesTruncated?'（仅展示前 200 条）':''}</summary>{view.issueCount===0?<p>本次未返回结构提示，不代表内容质量或合规通过。</p>:<ul>{view.issues.map((issue,index)=><li key={index}><code>{issue.code}</code> · {issue.severity==='block'?'阻止':'提示'}<p>{sourcePreflightIssueMessage(issue.code,issue.messageKey)}</p>{issue.locator.kind==='unit'?<button type="button" disabled={disabled} onClick={()=>onNavigate(issue.locator.kind==='unit'?issue.locator.start:0,pin)}>定位单元 {issue.locator.ordinal+1}</button>:<span>文档级提示，原解析器未提供精确位置。</span>}</li>)}</ul>}</details>
      {view.issuesTruncated&&<SourcePreflightIssuesPane client={client} projectId={projectId} view={view} active={active} blocked={disabled} onNavigate={onNavigate} onFailure={onFailure}/>}
      <details><summary>范围内原文预览{view.preview.truncated?'（有界片段，并非全部选文）':''}</summary>{view.preview.units.map(unit=><article key={unit.ordinal}><small>单元 {unit.ordinal+1} · {unitNames[unit.kind]} · [{unit.start}, {unit.end}){unit.end<unit.unitEnd?' · 本单元片段未展示完':''}</small><strong>{unit.title||unitNames[unit.kind]}{unit.labelTruncated?'（标签已缩短）':''}</strong>{unit.speaker!==null&&<span> · {unit.speaker}</span>}<pre>{unit.text}</pre></article>)}</details>
      {view.nextActions.map(action=><div className="source-preflight-next" key={action.actionId}><h4>下一步 · 建立故事档案</h4><p>携带本次来源修订与所选范围进入下一页，之后仍需明确点击“开始新提取”。</p>{action.reasonCodes.map(reason=><p key={reason}>{reasonLabels[reason]}</p>)}<button type="button" className="button subtle" disabled={disabled||!action.enabled} onClick={()=>onContinue(view)}>{action.enabled?'带入来源，前往故事档案':'当前范围暂不可继续'}</button></div>)}
    </div>}
  </section>;
}
