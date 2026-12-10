import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {TrendReviewReportSchema,type TrendReviewReport} from '@camery/ir/trend-review';
import {TrendReviewExportSchema,TrendReviewReadingNotesSchema,type TrendReviewExport,type TrendReviewReadingNotes} from '@camery/ir/trend-review-files';
import {TrendReviewDeliverySchema,type TrendReviewDelivery} from '@camery/ir/trend-review-delivery';
import {TrendReviewRunPanel} from './TrendReviewRunPanel.js';
import {TrendReviewReadingOffer} from './TrendReviewReadingOffer.js';
import type {TrendReviewReadingNavigation} from './trend-review-navigation.js';
import './trend-review-styles.css';

const FILE_BYTES=67_239_936,PAGE=20;
type Result=TrendReviewReport['results'][number];
type Match=Result['matches'][number];
type Position=Result['sourcePositions'][number];
interface OpenedReport{name:string;report:TrendReviewReport;bundle:TrendReviewExport|null;delivery:TrendReviewDelivery|null}
interface Viewing{matches:Set<number>;positions:Set<number>}
type PreviousViewing=TrendReviewReadingNotes['notes'][number]['viewing'];
const EMPTY_VIEW:Viewing={matches:new Set(),positions:new Set()};
const stateLabels={current:'来源未变',changed:'来源已变化',deleted:'来源已删除',unavailable:'来源状态不可用'} as const;
const fieldLabels={title:'标题',summary:'概要',quote:'短引用'} as const;

async function localJson(file:File):Promise<unknown>{
  if(file.size<1||file.size>FILE_BYTES)throw new Error('file capacity');
  const buffer=await file.arrayBuffer();
  if(buffer.byteLength>FILE_BYTES)throw new Error('file capacity');
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buffer);
  return JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text) as unknown;
}
function sourceHref(value:string):string|null{
  try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
function noteSource(opened:OpenedReport):TrendReviewReadingNotes['source']{
  const {report,bundle}=opened,source=report.source;
  return {
    reportId:bundle?.reportId??null,reportDigest:bundle?.reportDigest??null,tenantId:bundle?.tenantId??null,projectId:source.projectId,packageId:source.packageId,
    evidenceHash:report.analysis.evidenceHash,configHash:report.analysis.configHash,asOf:report.analysis.asOf,
    minDistinctItems:report.results[0]!.minDistinctItems,projectKey:source.projectKey,objectId:source.selector.objectId,objectVersion:source.selector.objectVersion,
    field:source.selector.field,range:{...source.range},sourceKind:source.kind,
    candidateId:report.kind==='candidate_trend_differentiation'?report.source.candidate.candidateId:null,
    candidateProof:report.kind==='candidate_trend_differentiation'?report.source.candidate.proof:null,
  };
}
function sameSource(left:TrendReviewReadingNotes['source'],right:TrendReviewReadingNotes['source']):boolean{
  return left.reportId===right.reportId&&left.reportDigest===right.reportDigest&&left.tenantId===right.tenantId&&left.projectId===right.projectId&&left.packageId===right.packageId&&left.evidenceHash===right.evidenceHash&&left.configHash===right.configHash
    &&left.asOf===right.asOf&&left.minDistinctItems===right.minDistinctItems&&left.projectKey===right.projectKey&&left.objectId===right.objectId&&left.objectVersion===right.objectVersion
    &&left.field===right.field&&left.range.start===right.range.start&&left.range.end===right.range.end&&left.sourceKind===right.sourceKind&&left.candidateId===right.candidateId&&left.candidateProof===right.candidateProof;
}
function missingRanges(total:number,shown:ReadonlySet<number>):string{
  const ranges:string[]=[];
  for(let index=0;index<total;){
    if(shown.has(index)){index++;continue;}
    const start=index;while(index+1<total&&!shown.has(index+1))index++;
    ranges.push(start===index?String(start+1):`${start+1}–${index+1}`);index++;
  }
  return ranges.join('、')||'无';
}
function downloadNotes(value:TrendReviewReadingNotes):void{
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`trend-review-notes-${value.source.objectId}.json`;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
function highlighted(text:string,start:number,locations:readonly Position[]):ReactNode[]{
  const intervals:Array<{start:number;end:number}>=[];
  for(const location of locations){
    const next={start:location.start-start,end:location.end-start},last=intervals.at(-1);
    if(last&&next.start<last.end)last.end=Math.max(last.end,next.end);else intervals.push(next);
  }
  const output:ReactNode[]=[];let cursor=0;
  intervals.forEach((location,index)=>{
    if(cursor<location.start)output.push(text.slice(cursor,location.start));
    output.push(<mark key={`${location.start}:${index}`} title={`UTF-16 [${start+location.start}, ${start+location.end})`}>{text.slice(location.start,location.end)}</mark>);
    cursor=location.end;
  });
  if(cursor<text.length)output.push(text.slice(cursor));return output;
}
function Metadata({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){
  return <dl className="review-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
function Pager({page,total,onChange,label}:{page:number;total:number;onChange:(page:number)=>void;label:string}){
  const pages=Math.max(1,Math.ceil(total/PAGE));
  return <nav className="review-pager" aria-label={label}><button type="button" disabled={page===0} onClick={()=>onChange(page-1)}>上一页</button><span>{total?`${page*PAGE+1}–${Math.min((page+1)*PAGE,total)}`:'0'} / {total}<small>第 {page+1} / {pages} 页</small></span><button type="button" disabled={page+1>=pages} onClick={()=>onChange(page+1)}>下一页</button></nav>;
}
function EvidenceRow({evidence,index}:{evidence:Match;index:number}){
  const [page,setPage]=useState(0),href=sourceHref(evidence.url);
  return <li className="review-evidence-row"><header><span className="review-small-index">{String(index+1).padStart(3,'0')}</span><div><strong>{evidence.platform}</strong><span>{fieldLabels[evidence.field]}字段 · {evidence.positions.length} 处字面位置</span></div></header>
    {href?<a href={href} target="_blank" rel="noopener noreferrer">{evidence.url}<span aria-hidden="true"> ↗</span></a>:<p className="review-unlinked-url">{evidence.url}</p>}
    <Metadata rows={[
      ['条目标识',<code>{evidence.itemId}</code>],['观察标识',<code>{evidence.signalId}</code>],['采集器',evidence.collectorId],
      ['采集时间',<time dateTime={evidence.collectedAt}>{evidence.collectedAt}</time>],['来源发布时间',evidence.publishedAt??'未提供'],['推送接收时间',evidence.receivedAt],
    ]}/>
    <div className="review-location-list" aria-label="证据原字段的 UTF-16 位置">{evidence.positions.slice(page*PAGE,(page+1)*PAGE).map((position,offset)=><code key={page*PAGE+offset}>[{position.start}, {position.end})</code>)}</div>
    {evidence.positions.length>PAGE&&<Pager page={page} total={evidence.positions.length} onChange={setPage} label={`证据 ${index+1} 的位置分页`}/>}
  </li>;
}

/** Local reading and notes only, including explicit acceptance of a complete historical archive from the host. */
export function TrendReviewPane({expectedTenantId,expectedProjectId,expectedUserId,incoming,active:visible=true}:{expectedTenantId?:string;expectedProjectId?:string;expectedUserId?:string;incoming?:TrendReviewReadingNavigation;active?:boolean}){
  const [opened,setOpened]=useState<OpenedReport|null>(null),[active,setActive]=useState(0),[matchPage,setMatchPage]=useState(0),[positionPage,setPositionPage]=useState(0);
  const [viewing,setViewing]=useState<Record<number,Viewing>>({}),[mechanismsShown,setMechanismsShown]=useState<Set<number>>(()=>new Set());
  const [notes,setNotes]=useState<Record<number,string>>({}),[previous,setPrevious]=useState<Record<number,PreviousViewing>>({});
  const [errors,setErrors]=useState<{report:string;notes:string}>({report:'',notes:''}),[message,setMessage]=useState('');
  const [loading,setLoading]=useState({report:false,notes:false});
  const jobs=useRef({report:0,notes:0}),readingRevision=useRef(0),noteId=useId();
  const [dismissed,setDismissed]=useState<TrendReviewReadingNavigation|null>(null);
  const readingBinding=useRef({incoming,visible,expectedTenantId,expectedProjectId,expectedUserId});readingBinding.current={incoming,visible,expectedTenantId,expectedProjectId,expectedUserId};
  useEffect(()=>()=>{jobs.current.report++;jobs.current.notes++;},[]);
  const report=opened?.report,result=report?.results[active],shown=viewing[active]??EMPTY_VIEW;
  useEffect(()=>{
    if(!visible||!opened||!result)return;
    setMechanismsShown(current=>current.has(active)?current:new Set([...current,active]));
    setViewing(current=>{
      const before=current[active]??EMPTY_VIEW,matches=new Set(before.matches),positions=new Set(before.positions);
      for(let index=matchPage*PAGE;index<Math.min((matchPage+1)*PAGE,result.matches.length);index++)matches.add(index);
      for(let index=positionPage*PAGE;index<Math.min((positionPage+1)*PAGE,result.sourcePositions.length);index++)positions.add(index);
      return {...current,[active]:{matches,positions}};
    });
  },[visible,opened,result,active,matchPage,positionPage]);
  const missingMatches=useMemo(()=>missingRanges(result?.matches.length??0,shown.matches),[result,shown.matches]);
  const missingPositions=useMemo(()=>missingRanges(result?.sourcePositions.length??0,shown.positions),[result,shown.positions]);
  const resetReading=()=>{setActive(0);setMatchPage(0);setPositionPage(0);setViewing({});setMechanismsShown(new Set());setNotes({});setPrevious({});setMessage('');};
  const clear=()=>{readingRevision.current++;jobs.current.report++;jobs.current.notes++;setOpened(null);setErrors({report:'',notes:''});setLoading({report:false,notes:false});resetReading();};
  const acceptArchive=(bundle:TrendReviewExport,revision:number):boolean=>{
    const actual=readingBinding.current;
    if(!incoming||actual.incoming!==incoming||!actual.visible||readingRevision.current!==revision||bundle.tenantId!==actual.expectedTenantId||bundle.projectId!==actual.expectedProjectId||bundle.subjectId!==actual.expectedUserId)return false;
    readingRevision.current++;jobs.current.report++;jobs.current.notes++;resetReading();setErrors({report:'',notes:''});setLoading({report:false,notes:false});
    setOpened({name:`原归档 · ${bundle.reportId}`,report:bundle.report,bundle,delivery:null});setDismissed(incoming);setMessage('已打开原归档的完整历史报告。本地札记仍为待定，没有重新分析或保存人工决定。');return true;
  };
  const openReport=async(file:File)=>{
    readingRevision.current++;const operation=++jobs.current.report;jobs.current.notes++;setOpened(null);resetReading();setErrors({report:'',notes:''});setLoading({report:true,notes:false});
    try{
      const value=await localJson(file);if(operation!==jobs.current.report)return;
      if(value!==null&&typeof value==='object'&&'schema' in value&&value.schema==='camery.trend-review-delivery/v1'){
        const parsed=TrendReviewDeliverySchema.safeParse(value);if(!parsed.success)throw new Error('delivery format');
        setOpened({name:file.name,report:parsed.data.archive.report,bundle:parsed.data.archive,delivery:parsed.data});
      }else if(value!==null&&typeof value==='object'&&'schema' in value&&value.schema==='camery.trend-review-export/v1'){
        const parsed=TrendReviewExportSchema.safeParse(value);if(!parsed.success)throw new Error('export format');
        setOpened({name:file.name,report:parsed.data.report,bundle:parsed.data,delivery:null});
      }else{
        const parsed=TrendReviewReportSchema.safeParse(value);if(!parsed.success)throw new Error('report format');
        setOpened({name:file.name,report:parsed.data,bundle:null,delivery:null});
      }
    }catch{if(operation===jobs.current.report)setErrors(current=>({...current,report:'文件未打开。请选择符合趋势审阅契约的 UTF-8 JSON 运行交付、报告或导出包，可带单个 BOM，文件最多 67,239,936 字节。'}));}
    finally{if(operation===jobs.current.report)setLoading(current=>({...current,report:false}));}
  };
  const importNotes=async(file:File)=>{
    if(!opened)return;
    readingRevision.current++;
    const captured=opened,operation=++jobs.current.notes,reportOperation=jobs.current.report;
    setErrors(current=>({...current,notes:''}));setMessage('');setLoading(current=>({...current,notes:true}));
    try{
      const value=await localJson(file);if(operation!==jobs.current.notes||reportOperation!==jobs.current.report)return;
      const parsed=TrendReviewReadingNotesSchema.safeParse(value);
      if(!parsed.success||!sameSource(parsed.data.source,noteSource(captured)))throw new Error('note source');
      for(const note of parsed.data.notes){
        const matching=captured.report.results[note.mechanismIndex];
        if(!matching||note.mechanism!==matching.segment.mechanism||note.viewing.matchTotal!==matching.matches.length||note.viewing.positionTotal!==matching.sourcePositions.length)throw new Error('note mechanism');
      }
      setNotes(current=>{const next={...current};for(const note of parsed.data.notes)next[note.mechanismIndex]=note.body;return next;});
      setPrevious(current=>{const next={...current};for(const note of parsed.data.notes)next[note.mechanismIndex]={...note.viewing};return next;});
      setMessage(`已恢复 ${parsed.data.notes.length} 条本地备注文字。上次展示数量仅供对照，本次展示集合没有由这些数量恢复。`);
    }catch{if(operation===jobs.current.notes&&reportOperation===jobs.current.report)setErrors(current=>({...current,notes:'备注未导入。请选择绑定同一归档、字段、范围、截止时间、阈值、配置、证据及候选 proof，且机制和完整数量一致的本地备注文件。'}));}
    finally{if(operation===jobs.current.notes&&reportOperation===jobs.current.report)setLoading(current=>({...current,notes:false}));}
  };
  const exportNotes=()=>{
    if(!opened)return;setErrors(current=>({...current,notes:''}));
    const value=TrendReviewReadingNotesSchema.safeParse({
      schema:'camery.trend-review-reading-notes/v1',status:'local_notes',humanDecision:'pending',draftedAt:new Date().toISOString(),source:noteSource(opened),
      notes:opened.report.results.map((entry,index)=>({mechanismIndex:index,mechanism:entry.segment.mechanism,body:notes[index]??'',viewing:{matchesShown:viewing[index]?.matches.size??0,matchTotal:entry.matches.length,positionsShown:viewing[index]?.positions.size??0,positionTotal:entry.sourcePositions.length}})),
    });
    if(!value.success){setErrors(current=>({...current,notes:'备注未导出。每条文字最多 4000 个 UTF-16 单元，且须为完整 Unicode、无空字符。'}));return;}
    try{downloadNotes(value.data);setMessage('已生成本地备注文件。状态仍为 local_notes / humanDecision: pending。');}catch{setErrors(current=>({...current,notes:'浏览器未能生成备注文件，请保留本页文字后重试。'}));}
  };
  const choose=(index:number)=>{setActive(index);setMatchPage(0);setPositionPage(0);};
  const bundle=opened?.bundle;
  const tenantMismatch=!!bundle&&!!expectedTenantId&&bundle.tenantId!==expectedTenantId;
  const projectMismatch=!!report&&!!expectedProjectId&&report.source.projectKey!==expectedProjectId;
  const note=notes[active]??'',invalidNote=note.length>4000||!note.isWellFormed()||note.includes('\0');
  const past=previous[active],positions=result?.sourcePositions.slice(positionPage*PAGE,(positionPage+1)*PAGE)??[];
  const sourceState=report?(report.kind==='native_trend_differentiation'?report.sourceState:report.candidateState):null;
  const incomingOffer=incoming&&incoming!==dismissed&&expectedTenantId&&expectedProjectId&&expectedUserId&&incoming.header.tenantId===expectedTenantId&&incoming.header.projectKey===expectedProjectId&&incoming.header.subjectId===expectedUserId?incoming:null;
  return <section className="trend-review" aria-label="趋势审阅与证据阅读"><header className="review-heading"><div><p className="review-eyebrow">CAMERY / REFERENCE READING</p><h1>趋势审阅札记<span>从文字线索，回到创作判断</span></h1><p>逐个机制查看完整来源位置，留下自己的差异化笔记。</p></div><div className="review-edition"><strong>本地阅读本</strong><span>报告快照 · 人工决定待定</span><small>不连接服务，不改变正式内容</small></div></header>
    {incomingOffer&&<TrendReviewReadingOffer key={incomingOffer.sequence} incoming={incomingOffer} owner={{tenantId:expectedTenantId!,projectId:expectedProjectId!,userId:expectedUserId!}} active={visible&&!loading.report&&!loading.notes} getReadingRevision={()=>readingRevision.current} onOpen={acceptArchive} onDismiss={()=>setDismissed(incomingOffer)}/>}
    <div className="review-layout"><aside className="review-rail"><section className="review-file-section"><span className="review-numeral">01 / OPEN</span><h2>打开报告</h2><p>选择宿主导出的文件，或从上方真实归档带入完整审阅包。</p><label className="review-file-label">选择本地 JSON<input type="file" accept=".json,application/json" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void openReport(file);}}/></label><small aria-live="polite">{loading.report?'正在读取文件…':opened?.name??'尚未打开报告'}</small>{errors.report&&<p className="review-error" role="alert">{errors.report}</p>}<button className="review-clear" type="button" onClick={clear} disabled={!opened&&!loading.report&&!errors.report}>清空本页</button></section>
      {report&&<section className="review-mechanism-nav"><div className="review-rail-heading"><h2>机制目录</h2><span>{String(report.results.length).padStart(2,'0')}</span></div><p>已展示 {mechanismsShown.size}/{report.results.length} 个机制<br/><small>未展示：{missingRanges(report.results.length,mechanismsShown)}</small></p><ol>{report.results.map((entry,index)=><li key={index}><button type="button" aria-pressed={active===index} onClick={()=>choose(index)}><span>{String(index+1).padStart(2,'0')}</span><strong>{entry.segment.mechanism}</strong><small>{mechanismsShown.has(index)?'已展示':'待展开'}</small></button></li>)}</ol></section>}
      <div className="review-margin-note"><span>READING, NOT APPROVAL</span><p>“展示”只记录页面实际展开的条目，不代表已读、语义认定或人工通过。</p><p>本地备注保留待定状态，供后续讨论使用。</p></div></aside>
      <section className="review-main" aria-label="趋势审阅报告">{!report||!result||!opened?<div className="review-empty"><span>字面相似 / 来源对照 / 本地札记</span><h2>把每一条线索<br/>放回它的位置</h2><p>报告保留的是规则捕获时的证据与版本。<br/>选择一份文件，开始逐项展开。</p><div aria-hidden="true">01 <i/> 16</div></div>:<>
        {(tenantMismatch||projectMismatch)&&<p className="review-context-alert" role="status">文件上下文不一致：{[tenantMismatch?'租户与当前工作区不同':'',projectMismatch?'项目与当前工作区不同':''].filter(Boolean).join('；')}。以下仍只展示这份文件，本页不会查询服务。</p>}
        {!bundle&&<p className="review-raw-notice">未附租户归档信息。不能由原始报告推定当前租户；归档 reportId 与 reportDigest 均未知。</p>}
        <section className="review-origin"><div className="review-origin-top"><strong data-candidate={report.kind==='candidate_trend_differentiation'}>{report.kind==='candidate_trend_differentiation'?'候选稿预览':report.source.selector.stage==='proposal'?'正式原生提案字段':'正式原生剧本字段'}</strong><span>捕获时源状态：{sourceState?stateLabels[sourceState]:'未提供'}</span></div><p>{report.source.projectKey} <span>/</span> {report.source.selector.collection} <code>{report.source.selector.field}</code></p><details><summary>展开版本、归档与证据范围</summary><Metadata rows={[
          ['业务项目',report.source.projectKey],['原生项目',<code>{report.source.projectId}</code>],['原生包',<code>{report.source.packageId}</code>],['Schema',report.source.schemaVersion],
          ['原生对象',<code>{report.source.selector.objectId} · v{report.source.selector.objectVersion}</code>],['字段',<code>{report.source.selector.field}</code>],['源快照 / 写版本',`${report.source.snapshotRevision} / ${report.source.writeVersion}`],
          ['报告复读快照 / 写版本',`${report.currentSnapshotRevision??'不可用'} / ${report.currentWriteVersion??'不可用'}`],['选取范围',`UTF-16 [${report.source.range.start}, ${report.source.range.end}) / 字段全长 ${report.source.textLength}`],
          ['所属集',report.source.episodeId??'提案范围'],['声音类型',report.source.voiceKind??'非台词字段'],['分析截止',<time dateTime={report.analysis.asOf}>{report.analysis.asOf}</time>],['证据窗口开始',report.analysis.windowStart],
          ['配置版本',report.analysis.configVersion],['配置 hash',<code>{report.analysis.configHash}</code>],['证据 hash',<code>{report.analysis.evidenceHash}</code>],['观察数量',report.analysis.coverage.observationCount],
          ['配置采集器',report.analysis.coverage.collectorIds.join(' / ')||'无'],['配置平台',report.analysis.coverage.platforms.join(' / ')||'无'],
        ]}/>{bundle?<div className="review-archive"><h3>本阅读本的原归档信息</h3><Metadata rows={[
          ['租户',bundle.tenantId],['任务',bundle.taskId],['使用者',bundle.subjectId],['归档时间',bundle.createdAt],['报告 ID',<code>{bundle.reportId}</code>],['报告 digest',<code>{bundle.reportDigest}</code>],['请求 digest',<code>{bundle.requestDigest}</code>],
        ]}/></div>:null}
          {report.kind==='candidate_trend_differentiation'&&<div className="review-candidate-details"><h3>候选原始来源绑定</h3><Metadata rows={[
            ['候选 ID',<code>{report.source.candidate.candidateId}</code>],['原始来源',report.source.candidate.sourceKind],['原始来源状态',report.source.candidate.sourceState],['候选状态',report.source.candidate.status],
            ['基线 / 预览版本',`${report.source.candidate.baseRevision} / ${report.source.candidate.previewRevision}`],['报告复读预览版本',report.currentPreviewRevision??'不可用'],['候选 proof',<code>{report.source.candidate.proof}</code>],
          ]}/><p>捕获时阻塞原因</p>{report.source.blockingReasons.length?<ul>{report.source.blockingReasons.map(reason=><li key={reason}><code>{reason}</code></li>)}</ul>:<p>文件未记录阻塞原因。</p>}</div>}
        </details><small>以上状态截至报告捕获与复读时刻，文件不能说明来源此刻是否变化。</small></section>
        {opened.delivery&&<TrendReviewRunPanel delivery={opened.delivery} mechanismIndex={active}/>}
        <article className="review-mechanism"><header className="review-mechanism-heading"><span className="review-large-index">{String(active+1).padStart(2,'0')}</span><div><p className="review-eyebrow">LITERAL MECHANISM / {report.results.length}</p><h2>{result.segment.mechanism}</h2><span className="review-status" data-repeated={result.status==='repeated_literal'}>{result.status==='repeated_literal'?'已达到字面重复阈值':'不同条目证据未达阈值'}</span></div></header>
          <div className="review-rule-totals"><div><strong>{result.distinctItemCount}<small> / {result.minDistinctItems}</small></strong><span>不同 item / 所需阈值</span></div><div><strong>{result.matches.length}</strong><span>原始证据字段命中</span></div><div><strong>{result.sourcePositions.length}</strong><span>本片段字面出现</span></div></div><p className="review-evidence-note">{result.evidenceNote}</p>
          <section className="review-source-section"><header className="review-section-heading"><h3>创作片段中的字面位置</h3><span>UTF-16 · [start, end)</span></header><p className="review-caption">本文件片段 [{report.source.range.start}, {report.source.range.end})，全字段长 {report.source.textLength}。正文保留完整所选片段，高亮对应下方本页位置。</p><pre className="review-manuscript">{highlighted(result.segment.text,report.source.range.start,positions)}</pre>
            <div className="review-display-progress"><span>位置已展示 <strong>{shown.positions.size}/{result.sourcePositions.length}</strong></span><details><summary>未展示位置范围</summary><p>{missingPositions}</p></details></div><ol className="review-source-positions" start={positionPage*PAGE+1}>{positions.map((position,index)=><li key={positionPage*PAGE+index}><span>{String(positionPage*PAGE+index+1).padStart(3,'0')}</span><code>[{position.start}, {position.end})</code></li>)}</ol><Pager page={positionPage} total={result.sourcePositions.length} onChange={setPositionPage} label="创作片段位置分页"/>
          </section>
          <section className="review-evidence-section"><header className="review-section-heading"><h3>原来源证据索引</h3><span>每页 20 条</span></header><p className="review-caption">文件仅含来源 URL、字段和位置元数据，没有原来源正文。下面的位置属于对应来源的标题、概要或短引用字段。</p><div className="review-display-progress"><span>证据已展示 <strong>{shown.matches.size}/{result.matches.length}</strong></span><details><summary>未展示证据范围</summary><p>{missingMatches}</p></details></div>{result.matches.length?<ol className="review-evidence-list" start={matchPage*PAGE+1}>{result.matches.slice(matchPage*PAGE,(matchPage+1)*PAGE).map((evidence,index)=><EvidenceRow key={`${active}:${evidence.signalId}:${evidence.field}`} evidence={evidence} index={matchPage*PAGE+index}/>)}</ol>:<p className="review-no-evidence">这份报告没有该机制的字面匹配来源；不能据此推断原创或市场机会。</p>}<Pager page={matchPage} total={result.matches.length} onChange={setMatchPage} label="来源证据分页"/></section>
          <section className="review-guidance"><p className="review-eyebrow">DIFFERENTIATION NOTES</p><h3>把差异写具体</h3>{result.mechanismsToAvoid.length>0&&<div className="review-avoid"><span>不直接沿用的机制线索</span>{result.mechanismsToAvoid.map(value=><p key={value}>{value}</p>)}</div>}<ol>{result.suggestions.map((suggestion,index)=><li key={index}>{suggestion}</li>)}</ol></section>
          <section className="review-local-notes"><header className="review-section-heading"><h3>这一机制的本地札记</h3><span>LOCAL NOTES / PENDING</span></header><label htmlFor={noteId}>写下你对机制、来源与差异方案的判断</label><textarea id={noteId} value={note} maxLength={4000} rows={7} disabled={loading.notes} aria-invalid={invalidNote} onChange={event=>{readingRevision.current++;setNotes(current=>({...current,[active]:event.target.value}));}} placeholder="例如：哪些因果推进相同？准备改变哪一个行动约束？还需要补看哪些来源？"/><div className="review-note-count"><span>仅保存在本页内存中，可手动导出</span><span>{note.length}/4000</span></div>{invalidNote&&<p className="review-error" role="alert">文字须为完整 Unicode 且不能含空字符，最多 4000 个 UTF-16 单元。</p>}{past&&<p className="review-previous">上次记录：证据展示 {past.matchesShown}/{past.matchTotal}，位置展示 {past.positionsShown}/{past.positionTotal}。这些数量没有恢复为本次展示集合。</p>}
            <div className="review-note-actions"><button type="button" onClick={exportNotes} disabled={loading.notes||invalidNote}>导出全部机制的本地备注 ↓</button><label className="review-notes-file">导入绑定此报告的备注<input type="file" accept=".json,application/json" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void importNotes(file);}}/></label></div>{loading.notes&&<p role="status">正在读取本地备注…</p>}{errors.notes&&<p className="review-error" role="alert">{errors.notes}</p>}{message&&<p className="review-message" role="status">{message}</p>}<p className="review-caption">导出状态固定为 local_notes / humanDecision: pending；本地札记不是共享评论或签核。</p>
          </section>
          <p className="review-caption">同一工作区内切换标签会保留本页。切换项目、断开工作区或关闭应用前，请先导出尚未保存到文件的备注。</p>
        </article>
      </>}</section>
    </div><footer className="review-footer"><span>CAMERY — REFERENCE DESK</span><span>字面证据 · 捕获快照 · 本地札记</span></footer>
  </section>;
}
