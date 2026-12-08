import {useEffect,useRef,useState} from 'react';
import type {ContinuityLedger} from '@camery/ir';
import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import type {ScreenplayPreviousCollection,ScreenplayPreviousPage} from '@camery/ir/screenplay-review';
import {ApiError,type ApiClient} from './api.js';

export type ScreenplayPreviousChoice={kind:'fact';factId:string}|{kind:'thread';threadId:string}|{kind:'character';value:ContinuityLedger['characters'][number]['value']};
interface Props {client:ApiClient;source:ScreenplayRecordsHeader;tenantId:string;userId:string;targetKey:string;targetOperation:ScreenplayDraft['continuity'][number]['op'];disabled:boolean;onChoose:(choice:ScreenplayPreviousChoice)=>void;onFailure:(problem:unknown)=>void}
interface Position {cursor:string|undefined;offset:number}
const labels={facts:'事实／规则／时间线',knowledge:'角色知情',characters:'角色状态',threads:'伏笔'} as const;
function Records({page,operation,disabled,onChoose}:{page:ScreenplayPreviousPage;operation:Props['targetOperation'];disabled:boolean;onChoose:Props['onChoose']}){
  const original=(record:unknown,digest:string)=><details><summary>完整原记录与原证据 JSON</summary><code>{digest}</code><pre>{JSON.stringify(record,null,2)}</pre></details>;
  switch(page.collection){
    case 'facts':return <>{page.items.map(row=><article className="screenplay-structure-definition" key={row.index}><h4>{row.record.kind} · {row.record.id}</h4><p>{row.record.text}</p><p>{row.record.retired===null?'前账记录为活动事实':'前账记录已退役，保留历史阅读'}</p>{original(row.record,row.digest)}<button type="button" disabled={disabled||row.record.retired!==null||!['retire_fact','learn','use_fact'].includes(operation)} onClick={()=>onChoose({kind:'fact',factId:row.record.id})}>将此活动事实 ID 带入当前候选声明</button></article>)}</>;
    case 'knowledge':return <>{page.items.map(row=><article className="screenplay-structure-definition" key={row.index}><h4>角色 {row.record.characterId}</h4><p>事实 {row.record.factId} · 原获知方式 {row.record.source.kind}</p>{original(row.record,row.digest)}<p>这是原知情记录；本集新增获知仍需单独声明和本稿证据。</p></article>)}</>;
    case 'characters':return <>{page.items.map(row=><article className="screenplay-structure-definition" key={row.index}><h4>原角色状态 {row.record.value.characterId}</h4><p>{row.record.value.summary}</p><p>包含原造型、位置与持物的完整引用和版本；复制后仍需本稿声明证据和原预览。</p>{original(row.record,row.digest)}<button type="button" disabled={disabled||operation!=='set_character'} onClick={()=>onChoose({kind:'character',value:row.record.value})}>明确复制此前账完整状态到候选</button></article>)}</>;
    case 'threads':return <>{page.items.map(row=><article className="screenplay-structure-definition" key={row.index}><h4>原伏笔 {row.record.id}</h4><p>{row.record.summary}</p><p>原计划回收分集：{row.record.payoffEpisodeId??'null · 未指定'} · {row.record.paidOff===null?'前账尚未记录回收':'前账已记录回收'}</p>{original(row.record,row.digest)}<button type="button" disabled={disabled||row.record.paidOff!==null||operation!=='payoff'} onClick={()=>onChoose({kind:'thread',threadId:row.record.id})}>将此未回收伏笔 ID 带入候选</button></article>)}</>;
  }
}

/** Original predecessor evidence is read independently; explicit choices update only the current candidate. */
export function ScreenplayPreviousLedgerPicker(props:Props){
  const scope=JSON.stringify([props.tenantId,props.userId,props.source.projectKey,props.source.candidateId,props.source.candidateDigest,props.source.preparationDigest,props.source.contextDigest,props.source.reportDigest,props.targetKey]),identity=useRef({scope,client:props.client,key:0});
  if(identity.current.scope!==scope||identity.current.client!==props.client)identity.current={scope,client:props.client,key:identity.current.key+1};
  return <PreviousSession key={identity.current.key} {...props}/>;
}
function PreviousSession({client,source,tenantId,userId,targetOperation,disabled,onChoose,onFailure}:Props){
  const[collection,setCollection]=useState<ScreenplayPreviousCollection>(targetOperation==='set_character'?'characters':targetOperation==='payoff'?'threads':'facts'),[search,setSearch]=useState(''),[page,setPage]=useState<{value:ScreenplayPreviousPage;trail:readonly Position[];index:number}|null>(null),[reading,setReading]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(!disabled),busy=useRef(false),epoch=useRef(0),controller=useRef<AbortController|null>(null);visible.current=!disabled;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{controller.current?.abort();epoch.current++;busy.current=false;setReading(false);setPage(null);},[disabled]);
  const locked=disabled||reading,shown=page?.value.collection===collection&&page.value.search===search?page:null;
  async function read(position:Position={cursor:undefined,offset:0},trail:readonly Position[]=[position],index=0){
    if(!visible.current||busy.current)return;controller.current?.abort();const job=++epoch.current,abort=new AbortController(),previous=page;controller.current=abort;busy.current=true;setReading(true);setError('');
    const current=()=>alive.current&&visible.current&&epoch.current===job&&!abort.signal.aborted;
    try{
      const value=await client.screenplayPreviousLedger(source.projectKey,{candidateId:source.candidateId,candidateDigest:source.candidateDigest,expectedPreparationDigest:source.preparationDigest,expectedContextDigest:source.contextDigest,expectedReportDigest:source.reportDigest,collection,search,...(position.cursor?{cursor:position.cursor}:{})},tenantId,userId,abort.signal);if(!current())return;
      const prior=value.previous;
      if(prior===null?source.episode.number!==1:prior.nativeProjectId!==source.nativeProjectId||prior.episode.number!==source.episode.number-1||prior.episode.id===source.episode.id||prior.ledgerSnapshotRevision>prior.adoptedRevision||prior.adoptedRevision>source.sourceSnapshotRevision)throw new ApiError('BAD_RESPONSE');
      if(value.items.length>0&&value.items[0]!.index!==position.offset||value.items.length===0&&position.offset!==0||position.cursor&&previous&&(value.catalogDigest!==previous.value.catalogDigest||value.total!==previous.value.total)||value.nextCursor!==null&&trail.slice(0,index+1).some(row=>row.cursor===value.nextCursor))throw new ApiError('BAD_RESPONSE');
      setPage({value,trail,index});
    }catch(problem){if(current()){setPage(null);const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='CONFLICT'?'原准备或报告窗口已变化，请明确重读原记录；没有换用新前账。':'未取得可靠的原前账记录，请明确重试；缺记录不按空账处理。');if(['UNAUTHENTICATED','FORBIDDEN'].includes(code))onFailure(problem);}}finally{if(current()){busy.current=false;setReading(false);}}
  }
  const choose=(choice:ScreenplayPreviousChoice)=>{if(!visible.current||busy.current||!shown||shown.value.previous===null)return;try{onChoose(structuredClone(choice));}catch{setError('原前账内容未能完整复制到候选，请保留原稿后明确重试。');}};
  return <details className="screenplay-previous-picker"><summary>读取原准备时保存的前账与证据</summary><p>这里是同一冻结上下文中的实际前账，不会切换到更新的账本。历史约束可供明确选择，当前预览与正式采用仍须重新核对。</p><div className="screenplay-draft-toolbar"><label>前账分区<select value={collection} disabled={locked} onChange={event=>{setCollection(event.target.value as ScreenplayPreviousCollection);setPage(null);}}>{Object.entries(labels).map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}</select></label><label>原 ID／原文搜索<input maxLength={120} value={search} disabled={locked} onChange={event=>{setSearch(event.target.value);setPage(null);}}/></label><button type="button" disabled={locked} onClick={()=>{void read();}}>明确读取此前账分区</button></div>{error&&<p className="screenplay-draft-warning" role="alert">{error}</p>}
    {shown&&<>{shown.value.previous===null?<p>previous:null · 原准备未保存前账引用。没有创建空账或据此认定写作就绪。</p>:<><p>原前集 {shown.value.previous.episode.number} · {shown.value.previous.episode.id} / v{shown.value.previous.episode.version}</p><p>原快照 {shown.value.previous.snapshot.id} / v{shown.value.previous.snapshot.version} · 原采用 revision {shown.value.previous.adoptedRevision} · 基线 {shown.value.baseCurrentness}</p><details><summary>原前账身份与摘要</summary><pre>{JSON.stringify(shown.value.previous,null,2)}</pre></details></>}<p>此筛选完整 {shown.value.total} 项 · 本页 {shown.value.items.length} 项。接收数量不是人审进度。</p>{shown.value.items.length===0&&shown.value.previous!==null&&<p>原前账的这个筛选没有记录，未替换或清空其他分区。</p>}<Records page={shown.value} operation={targetOperation} disabled={locked} onChoose={choose}/><div className="screenplay-draft-toolbar"><button type="button" disabled={locked||shown.index===0} onClick={()=>{const index=shown.index-1,position=shown.trail[index];if(position)void read(position,shown.trail,index);}}>上一页前账</button><span>第 {shown.index+1} 页 · 每页最多 20 项</span><button type="button" disabled={locked||!shown.value.nextCursor} onClick={()=>{const cursor=shown.value.nextCursor,last=shown.value.items.at(-1);if(cursor&&last){const position={cursor,offset:last.index+1};void read(position,[...shown.trail.slice(0,shown.index+1),position],shown.index+1);}}}>下一页前账</button></div></>}
  </details>;
}
