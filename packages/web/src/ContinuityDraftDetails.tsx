import {useEffect,useMemo,useRef,useState} from 'react';
import type {ContinuityDraft,ContinuityEvent} from '@camery/ir';
import {continuityOperationNames} from './continuity-event-presentation.js';
import {continuityRecordContains} from './continuity-ledger-reading.js';
import {ContinuityCharacterStateDetails} from './ContinuityCharacterStateDetails.js';
import {ContinuityEvidenceHistoryPane,type ContinuityEvidenceReader} from './ContinuityEvidenceHistoryPane.js';
import type {ContinuityIssueFocus} from './continuity-issue-location.js';
import './continuity-ledger-details.css';

interface Props{draft:ContinuityDraft;nativeProjectId:string;snapshotRevision:number;valueDigest:string;sourceLabel:string;active:boolean;reader:ContinuityEvidenceReader;incomingFocus?:ContinuityIssueFocus|undefined}
function Original({value}:{value:ContinuityEvent}){const[open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>本声明完整原 JSON</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function Fields({event}:{event:ContinuityEvent}){
  switch(event.op){
    case 'assert_fact':return <><p>原事实 {event.factId} · {{fact:'事实',world_rule:'世界规则',timeline:'时间线'}[event.kind]}</p><div className="continuity-ledger-prose">{event.text}</div></>;
    case 'retire_fact':return <p>声明退役原事实 {event.factId}。</p>;
    case 'learn':return <><p>角色 {event.characterId} 获知原事实 {event.factId}。</p><p>声明获知方式：{{witness:'目睹',told:'被告知',deduced:'推断'}[event.source.kind]}</p>{event.source.kind==='told'&&<p>原告知者 {event.source.fromCharacterId}</p>}{event.source.kind==='deduced'&&<><h5>全部原推断依据</h5><ul>{event.source.factIds.map((id,index)=><li key={index}>{id}</li>)}</ul></>}</>;
    case 'use_fact':return <p>角色 {event.characterId} 使用原事实 {event.factId}。该声明本身不表示角色已经知情，仍沿原规则检查。</p>;
    case 'set_character':return <ContinuityCharacterStateDetails value={event.value}/>;
    case 'plant':return <><p>原伏笔 {event.threadId} · 计划回收分集 {event.payoffEpisodeId??'null · 原声明未指定'}</p><div className="continuity-ledger-prose">{event.summary}</div></>;
    case 'payoff':return <p>声明回收原伏笔 {event.threadId}。配对和是否允许回收仍沿原规则检查。</p>;
  }
}
export function ContinuityDraftDetails(props:Props){
  const scope=useRef({draft:props.draft,digest:props.valueDigest,project:props.nativeProjectId,snapshot:props.snapshotRevision,key:0});
  if(scope.current.draft!==props.draft||scope.current.digest!==props.valueDigest||scope.current.project!==props.nativeProjectId||scope.current.snapshot!==props.snapshotRevision)scope.current={draft:props.draft,digest:props.valueDigest,project:props.nativeProjectId,snapshot:props.snapshotRevision,key:scope.current.key+1};
  return <DraftSession key={scope.current.key} {...props}/>;
}
function DraftSession({draft,nativeProjectId,snapshotRevision,valueDigest,sourceLabel,active,reader,incomingFocus}:Props){
  const [operation,setOperation]=useState<ContinuityEvent['op']|'all'>('all'),[search,setSearch]=useState(''),[page,setPage]=useState(0);
  const [focused,setFocused]=useState<ContinuityIssueFocus|null>(null),appliedFocus=useRef<number|null>(null),scrolledFocus=useRef<number|null>(null),targetNode=useRef<HTMLLIElement|null>(null);
  useEffect(()=>{if(!incomingFocus||incomingFocus.kind!=='draft_event'||incomingFocus.sourceDigest!==valueDigest){setFocused(null);return;}if(!active||appliedFocus.current===incomingFocus.sequence||draft.events[incomingFocus.index]?.id!==incomingFocus.id)return;appliedFocus.current=incomingFocus.sequence;setOperation('all');setSearch('');setPage(Math.floor(incomingFocus.index/20));setFocused(incomingFocus);},[active,incomingFocus,draft,valueDigest]);
  const counts=useMemo(()=>{const result=Object.fromEntries(Object.keys(continuityOperationNames).map(key=>[key,0])) as Record<ContinuityEvent['op'],number>;for(const event of draft.events)result[event.op]++;return result;},[draft]);
  const indices=useMemo(()=>draft.events.flatMap((event,index)=>(operation==='all'||event.op===operation)&&(search===''||continuityRecordContains(event,search))?[index]:[]),[draft,operation,search]),pages=Math.max(1,Math.ceil(indices.length/20)),position=Math.min(page,pages-1);
  useEffect(()=>{if(!active||!focused||incomingFocus?.sequence!==focused.sequence||scrolledFocus.current===focused.sequence||!targetNode.current)return;scrolledFocus.current=focused.sequence;targetNode.current.focus({preventScroll:true});targetNode.current.scrollIntoView({block:'center',behavior:'auto'});},[active,focused,incomingFocus,position,indices]);
  return <section className="continuity-ledger-details" aria-label="本集连续性声明明细"><header><div><p>CONTINUITY / EPISODE DECLARATIONS</p><h3>这一集，声明了哪些变化。</h3></div><span>{sourceLabel}</span></header><p>这是完整原声明稿，尚不表示每条声明均被接受或已经写入正式账本。规则问题、人工理由、采用和真人交接仍分别处理；不根据筛选或阅读推断通过。</p>
    <dl><div><dt>原分集 / 原生项目</dt><dd>{draft.episodeId} / {nativeProjectId}</dd></div><div><dt>来源快照</dt><dd>r{snapshotRevision}</dd></div><div><dt>完整声明稿源值摘要</dt><dd>{valueDigest}</dd></div></dl><div className="continuity-ledger-controls"><label>声明类型<select value={operation} disabled={!active} onChange={event=>{setOperation(event.target.value as typeof operation);setPage(0);}}><option value="all">全部声明 · {draft.events.length}</option>{(Object.keys(continuityOperationNames) as ContinuityEvent['op'][]).map(key=><option key={key} value={key}>{continuityOperationNames[key]} · {counts[key]}</option>)}</select></label><label>按原 ID／正文／证据搜索<input value={search} maxLength={120} disabled={!active} onChange={event=>{setSearch(event.target.value);setPage(0);}}/></label></div>
    <p role="status">原稿 {draft.events.length} 条 · 当前筛选 {indices.length} 条 · 每页 20 条，按原声明顺序并保留原编号。搜索区分大小写，保留原空白。</p>
    {focused&&<p role="status">原问题定位：{focused.code} · {focused.path} · 原声明 {focused.id}。定位只重置本区阅读筛选，原人审理由保持。<button type="button" disabled={!active} onClick={()=>setFocused(null)}>清除定位标记</button></p>}
    {indices.length===0?<p>{draft.events.length===0?'原稿声明数组为空，不等于没有连续性问题或已经就绪。':'当前筛选没有匹配声明，原稿保持。'}</p>:<ol>{indices.slice(position*20,(position+1)*20).map(index=>{const event=draft.events[index]!,selected=focused?.kind==='draft_event'&&focused.index===index&&focused.id===event.id;return <li key={index} value={index+1} ref={selected?targetNode:undefined} tabIndex={selected?-1:undefined} className={selected?'is-focused':undefined} aria-current={selected?'location':undefined}><span className="continuity-ledger-index">原第 {index+1} 条</span><h4>{continuityOperationNames[event.op]} · {event.id}</h4><code>{event.op}</code><Fields event={event}/><section className="continuity-ledger-evidence"><h5>原声明证据</h5><p>{event.evidence.event.kind} · {event.evidence.event.id} / v{event.evidence.event.version}</p><blockquote>{event.evidence.quote}</blockquote><ContinuityEvidenceHistoryPane reader={reader} nativeProjectId={nativeProjectId} ledgerSnapshotRevision={snapshotRevision} sourceDigest={valueDigest} evidence={{episodeId:draft.episodeId,eventId:event.id,order:index+1,evidence:event.evidence}} active={active}/></section><Original value={event}/></li>;})}</ol>}
    <nav aria-label="连续性声明分页"><button type="button" disabled={!active||position===0} onClick={()=>setPage(position-1)}>上一页声明</button><span>第 {position+1} / {pages} 页</span><button type="button" disabled={!active||position+1>=pages} onClick={()=>setPage(position+1)}>下一页声明</button></nav>
  </section>;
}
