import {useEffect,useRef,useState,type ReactNode} from 'react';
import {CONTINUITY_SCHEMA_VERSION,ANCHOR_NATIVE_SCHEMA_VERSION,type LedgerEvidence} from '@camery/ir';
import type {FormalScriptCatalogPage,FormalScriptCatalogQuery,FormalScriptTextPage,FormalScriptTextQuery,FormalScriptLedgerPage,FormalScriptLedgerQuery} from '@camery/ir/formal-script';
import {ApiClient,ApiError} from './api.js';
import {ScreenplayRecordsPane} from './ScreenplayRecordsPane.js';
import type {ScreenplayReviewPending} from './screenplay-review-pending.js';
import type {ScreenplayPreparePending} from './screenplay-prepare-pending.js';
import type {ScreenplayFinalizationPending} from './screenplay-finalization-pending.js';
import type {ScreenplayGenerationDeliveryPending} from './screenplay-generation-delivery-pending.js';
import type {ScreenplayLaunchPending} from './screenplay-launch-pending.js';
import {ContinuityNextNavigationSchema,type ContinuityNextNavigation} from '@camery/ir/continuity-next-episode';
import './formal-script-styles.css';
import {readFormalScriptDocument} from './formal-script-export-download.js';
import {captureScreenplayProductionRunReference,type ScreenplayGenerationNavigation} from './screenplay-production-navigation.js';
import type {ScreenplayEditorialReference} from './screenplay-editorial-navigation.js';
import type {ScreenplayRecordNavigation} from './screenplay-record-navigation.js';
import {captureLineCommentNavigationReference,type LineCommentNavigationReference} from './line-comment-navigation.js';
import {captureTrendFormalSourceReference,type TrendFormalSourceReference} from './trend-formal-source-handoff.js';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;incomingGeneration?:ScreenplayGenerationNavigation;incomingRecord?:ScreenplayRecordNavigation;onQualitySource?:(reference:ScreenplayEditorialReference)=>void;onComplianceSource?:(reference:ScreenplayEditorialReference)=>void;onFailure:(problem:unknown)=>void;onOpenVersions:()=>void;onOpenComments:()=>void;onLineDiscussionSource?:(reference:LineCommentNavigationReference)=>void;onTrendLineSource?:(reference:LineCommentNavigationReference)=>void;onTrendFieldSource?:(reference:TrendFormalSourceReference)=>void;onScreenplayReviewPendingChange:(entry:ScreenplayReviewPending|null)=>void;initialPreparePending?:ScreenplayPreparePending|undefined;onPreparePendingChange:(entry:ScreenplayPreparePending|null)=>void;initialFinalizationPending?:ScreenplayFinalizationPending|undefined;onFinalizationPendingChange:(entry:ScreenplayFinalizationPending|null)=>void;initialGenerationDeliveryPending?:ScreenplayGenerationDeliveryPending|undefined;onGenerationDeliveryPendingChange:(entry:ScreenplayGenerationDeliveryPending|null)=>void;initialLaunchPending?:ScreenplayLaunchPending|undefined;onLaunchPendingChange:(entry:ScreenplayLaunchPending|null)=>void;onOpenNativeCandidate:(id:string)=>void;nextEpisodeNavigation?:ContinuityNextNavigation|undefined}
type Head=Awaited<ReturnType<ApiClient['getWorkbenchState']>>;
type Caps=Awaited<ReturnType<ApiClient['formalScriptCapabilities']>>;
type Collection=FormalScriptCatalogQuery['collection'];
type Episode=Extract<FormalScriptCatalogPage,{collection:'episodes'}>['items'][number];
type Scene=Extract<FormalScriptCatalogPage,{collection:'scenes'}>['items'][number];
type NativeLine=Extract<FormalScriptCatalogPage,{collection:'lines'}>['items'][number];
type NativeBeat=Extract<FormalScriptCatalogPage,{collection:'beats'}>['items'][number];
type LedgerHeader=Extract<FormalScriptCatalogPage,{collection:'continuity_snapshots'}>['items'][number];
type LedgerSection=FormalScriptLedgerQuery['section'];
type TextField=FormalScriptTextQuery['field'];
interface Source{projectKey:string;projectId:string;packageId:string;schemaVersion:Head['schemaVersion'];snapshotRevision:number;writeVersion:number}
interface Page<T>{value:T;trail:Array<string|undefined>;index:number}
interface CatalogView extends Page<FormalScriptCatalogPage>{query:FormalScriptCatalogQuery}
interface TextObject{collection:FormalScriptTextQuery['collection'];id:string;version:number;episodeId:string;label:string;fields:Array<{field:TextField;total:number}>}
interface TextCursor{token:string|undefined;start:number}
interface TextView{value:FormalScriptTextPage;trail:TextCursor[];index:number}
interface LedgerView extends Page<FormalScriptLedgerPage>{query:FormalScriptLedgerQuery}
interface Ticket{epoch:number;controller:AbortController;navigationKey:string}
const voice={on_screen:'画内对白',inner_monologue:'内心独白',off_screen:'画外对白',narration:'旁白'} as const;
const fieldNames:Record<TextField,string>={script_text:'场景正文',start_state:'开场状态',end_state:'结束状态',summary:'节拍摘要',text:'台词原文',delivery:'演绎说明'};
const collectionNames:Record<Collection,string>={episodes:'分集',scenes:'场景',beats:'节拍',lines:'台词本',continuity_snapshots:'类型化四账'};
const ledgerNames:Record<LedgerSection,string>={facts:'事实与规则',knowledge:'角色知情',characters:'角色状态',threads:'伏笔',dependencies:'直接依赖'};
const dependencyNames={current:'直接 pin 版本一致',changed:'有直接 pin 版本变化',missing:'有直接 pin 不存在'} as const;
function problemText(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接工作区。',FORBIDDEN:'当前身份没有读取该项目正式内容的权限。',CONFLICT:'正式上下文或来源已变化，旧页面已清空，请明确重读双版本。',SNAPSHOT_STALE:'正式快照已变化，请明确重读。',WRITE_VERSION_CONFLICT:'写版本已变化，请明确重读。',BAD_RESPONSE:'来源、版本或分页绑定不完整，旧页面已清空，请明确重读。',NOT_FOUND:'原生对象或所选版本已不存在，请重读目录。',INVALID_REQUEST:'所选原生范围或字段不符合当前契约。',INPUT_LIMIT:'完整原生记录或导出超出预算（TXT／CSV 最多 8 MiB），未提供截断副本。',HASH_FAILED:'完整文件摘要无法核对，未提供未确认的下载。',STORAGE_FAILED:'正式阅读服务暂不可用，请稍后明确重试。',PROJECT_BINDING_MISSING:'业务项目尚未关联正式原生项目。'} as Record<string,string>)[code]??'暂时无法取得可靠的正式内容，请保留原始版本信息后重试。';}
function Rows({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){return <dl className="formal-script-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;}
function Raw({value}:{value:unknown}){return <details className="formal-script-json"><summary>完整原生 JSON</summary><pre>{JSON.stringify(value,null,2)}</pre></details>;}
function Evidence({value,label}:{value:LedgerEvidence;label:string}){
  return <section className="formal-ledger-evidence"><h4>{label}</h4><Rows rows={[
    ['证据所属集',value.episodeId],['账本事件 / 顺序',`${value.eventId} / ${value.order}`],['原生事件',`${value.evidence.event.kind} / ${value.evidence.event.id} / v${value.evidence.event.version}`],
  ]}/><blockquote>{value.evidence.quote}</blockquote></section>;
}
function LedgerRows({value}:{value:FormalScriptLedgerPage}){
  switch(value.section){
    case 'facts':return <>{value.items.map(item=><article key={item.id} className="formal-ledger-row"><header><h3>{item.id}</h3><span>{item.kind}</span></header><p>{item.text}</p><Evidence value={item.introduced} label="引入证据"/>{item.retired?<Evidence value={item.retired} label="退役证据"/>:<p className="formal-script-hint">未记录退役事件。</p>}<Raw value={item}/></article>)}</>;
    case 'knowledge':return <>{value.items.map((item,index)=><article key={`${item.characterId}:${item.factId}:${index}`} className="formal-ledger-row"><header><h3>角色知情</h3><span>{item.source.kind}</span></header><Rows rows={[
      ['角色 ID',item.characterId],['事实 ID',item.factId],['获知方式',item.source.kind==='witness'?'witness · 亲历':item.source.kind==='told'?`told · 由角色 ${item.source.fromCharacterId} 告知`:`deduced · 从事实 ${item.source.factIds.join('、')} 推导`],
    ]}/><Evidence value={item.learned} label="获知证据"/><Raw value={item}/></article>)}</>;
    case 'characters':return <>{value.items.map(item=><article key={item.value.characterId} className="formal-ledger-row"><header><h3>角色状态</h3><span>{item.value.characterId}</span></header><p>{item.value.summary}</p><Rows rows={[
      ['外观引用',item.value.appearance?`${item.value.appearance.id} / v${item.value.appearance.version}`:'未记录'],['所在位置',item.value.spot?`${item.value.spot.id} · location ${item.value.spot.location.id} / v${item.value.spot.location.version}`:'未记录'],['持有物',item.value.holding.length?item.value.holding.map(ref=>`${ref.id} / v${ref.version}`).join('；'):'未记录持有物'],
    ]}/><Evidence value={item.changed} label="状态改变证据"/><Raw value={item}/></article>)}</>;
    case 'threads':return <>{value.items.map(item=><article key={item.id} className="formal-ledger-row"><header><h3>{item.id}</h3><span>伏笔</span></header><p>{item.summary}</p><p className="formal-script-hint">声明的回收分集：{item.payoffEpisodeId??'未指定'}</p><Evidence value={item.planted} label="埋设证据"/>{item.paidOff?<Evidence value={item.paidOff} label="回收证据"/>:<p className="formal-script-hint">未记录 payoff 事件。</p>}<Raw value={item}/></article>)}</>;
    case 'dependencies':return <>{value.items.map(item=><article key={`${item.id}:${item.version}`} className="formal-ledger-row"><header><h3>{item.id}</h3><span>{dependencyNames[item.state]}</span></header><Rows rows={[
      ['记录 pin 版本',item.version],['当前上下文版本',item.currentVersion??'不存在'],['直接对照结果',item.state],
    ]}/><p className="formal-script-hint">只对照这一条直接 pin，不代表传递依赖或采用事务已经核验。</p><Raw value={item}/></article>)}</>;
  }
}
function Pager({index,next,disabled,onPrevious,onNext}:{index:number;next:string|null;disabled:boolean;onPrevious:()=>void;onNext:()=>void}){
  return <nav className="formal-script-pagination" aria-label="原生内容分页"><button type="button" disabled={disabled||index===0} onClick={onPrevious}>上一页</button><span>第 {index+1} 页</span><button type="button" disabled={disabled||next===null} onClick={onNext}>下一页</button></nav>;
}

export function FormalScriptPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  return <FormalScriptSession key={scope.current.key} {...props}/>;
}
function FormalScriptSession({client,generation,projectId,expectedTenantId,expectedUserId,active,onFailure,onOpenVersions,onOpenComments,onLineDiscussionSource,onTrendLineSource,onTrendFieldSource,onScreenplayReviewPendingChange,initialPreparePending,onPreparePendingChange,initialFinalizationPending,onFinalizationPendingChange,initialGenerationDeliveryPending,onGenerationDeliveryPendingChange,initialLaunchPending,onLaunchPendingChange,onOpenNativeCandidate,nextEpisodeNavigation,incomingGeneration,incomingRecord,onQualitySource,onComplianceSource}:Props){
  const navigationKey=JSON.stringify(nextEpisodeNavigation??null),navigation=useRef(navigationKey);navigation.current=navigationKey;
  const generationKey=JSON.stringify(incomingGeneration??null),generationNavigation=useRef(generationKey);generationNavigation.current=generationKey;
  const proposed=incomingGeneration?.reference,generationTarget=proposed&&proposed.tenantId===expectedTenantId&&proposed.projectKey===projectId&&proposed.subjectId===expectedUserId?proposed:null;
  const [contextNavigation,setContextNavigation]=useState(navigationKey),[caps,setCaps]=useState<Caps|null>(null),[storedSource,setSource]=useState<Source|null>(null),[catalogs,setCatalogs]=useState<Partial<Record<Collection,CatalogView>>>({});
  const [storedEpisode,setEpisode]=useState<Episode|null>(null),[scene,setScene]=useState<Scene|null>(null),[scenePool,setScenePool]=useState<Scene[]>([]),[speakers,setSpeakers]=useState<NativeLine['speaker'][]>([]),[sceneFilter,setSceneFilter]=useState(''),[speakerFilter,setSpeakerFilter]=useState(''),[view,setView]=useState<Exclude<Collection,'episodes'>>('scenes');
  const source=contextNavigation===navigationKey?storedSource:null,episode=source?storedEpisode:null;
  const [textObject,setTextObject]=useState<TextObject|null>(null),[textField,setTextField]=useState<TextField>('script_text'),[textPage,setTextPage]=useState<TextView|null>(null),[ledgerHeader,setLedgerHeader]=useState<LedgerHeader|null>(null),[ledgerSection,setLedgerSection]=useState<LedgerSection>('facts'),[ledgerPage,setLedgerPage]=useState<LedgerView|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[stale,setStale]=useState(false),[exportNotice,setExportNotice]=useState('');
  const alive=useRef(true),visible=useRef(active),failure=useRef(onFailure),controller=useRef<AbortController|null>(null),epoch=useRef(0);
  visible.current=active;failure.current=onFailure;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current){setBusy(false);setExportNotice('');}};
  const begin=():Ticket|null=>{if(!alive.current||!visible.current)return null;cancel();const request=new AbortController();controller.current=request;setBusy(true);return {epoch:epoch.current,controller:request,navigationKey:navigation.current};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&epoch.current===ticket.epoch&&navigation.current===ticket.navigationKey&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket))setBusy(false);};
  const clearText=()=>{setTextObject(null);setTextPage(null);};
  const clearContext=()=>{setSource(null);setCatalogs({});setEpisode(null);setScene(null);setScenePool([]);setSpeakers([]);setSceneFilter('');setSpeakerFilter('');clearText();setLedgerHeader(null);setLedgerPage(null);};
  const failed=(problem:unknown)=>{
    if(problem instanceof ApiError&&['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','BAD_RESPONSE'].includes(problem.code)){clearContext();setStale(true);}
    setError(problemText(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))failure.current(problem);
  };
  const sameSource=(value:Source,expected:Source)=>{
    if(value.projectKey!==projectId||value.projectId!==expected.projectId||value.packageId!==expected.packageId||value.schemaVersion!==expected.schemaVersion)throw new ApiError('BAD_RESPONSE');
    if(value.snapshotRevision!==expected.snapshotRevision||value.writeVersion!==expected.writeVersion)throw new ApiError('CONFLICT');
  };
  const versions=(context:Source)=>({expectedSnapshotRevision:context.snapshotRevision,expectedWriteVersion:context.writeVersion});
  const loadCapabilities=async():Promise<void>=>{const ticket=begin();if(!ticket)return;setError('');try{const value=await client.formalScriptCapabilities(projectId,ticket.controller.signal);if(current(ticket))setCaps(value);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{cancel();clearContext();setStale(false);setError('');},[navigationKey]);
  useEffect(()=>{if(!active)cancel();else if(caps===null)void loadCapabilities();},[active,navigationKey]);
  const baseline=async():Promise<void>=>{
    if(!caps?.enabled)return;cancel();clearContext();setError('');const ticket=begin();if(!ticket)return;
    try{
      const head=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!current(ticket))return;
      const query:FormalScriptCatalogQuery={expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,collection:'episodes',limit:20};
      const value=await client.formalScriptCatalog(projectId,query,head.projectId,ticket.controller.signal);if(!current(ticket))return;
      if(value.schemaVersion!==head.schemaVersion)throw new ApiError('BAD_RESPONSE');
      setContextNavigation(ticket.navigationKey);setSource({projectKey:value.projectKey,projectId:value.projectId,packageId:value.packageId,schemaVersion:value.schemaVersion,snapshotRevision:value.snapshotRevision,writeVersion:value.writeVersion});setCatalogs({episodes:{value,query,trail:[undefined],index:0}});setStale(false);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const readNavigation=async():Promise<void>=>{
    const parsed=ContinuityNextNavigationSchema.safeParse(nextEpisodeNavigation);if(!parsed.success||!caps?.enabled)return;const target=parsed.data,ticket=begin();if(!ticket)return;clearContext();setError('');
    try{const head=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!current(ticket))return;if(head.projectId!==target.nativeProjectId||head.snapshotRevision!==target.snapshotRevision)throw new ApiError('CONFLICT');const value=await client.formalScriptEpisode(projectId,{expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,episodeId:target.episodeId},target.nativeProjectId,ticket.controller.signal);if(!current(ticket))return;if(value.schemaVersion!==head.schemaVersion)throw new ApiError('BAD_RESPONSE');setContextNavigation(ticket.navigationKey);setSource({projectKey:value.projectKey,projectId:value.projectId,packageId:value.packageId,schemaVersion:value.schemaVersion,snapshotRevision:value.snapshotRevision,writeVersion:value.writeVersion});setEpisode(value.episode);setCatalogs({});setView('scenes');setStale(false);}catch(problem){if(current(ticket)){failed(problem);if(problem instanceof ApiError&&['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'].includes(problem.code))setError('下集导航的原生项目或快照已变化；请返回原生四账入口明确重读下集约束，不自动换用新版本。');}}finally{finish(ticket);}
  };
  const readGenerationEpisode=async():Promise<void>=>{
    if(!generationTarget||!caps?.enabled)return;const ticket=begin();if(!ticket)return;const selected=generationNavigation.current,valid=()=>current(ticket)&&generationNavigation.current===selected;clearContext();setError('');
    try{const target=captureScreenplayProductionRunReference(generationTarget),head=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!valid())return;if(head.projectId!==target.nativeProjectId)throw new ApiError('CONFLICT');const value=await client.formalScriptEpisode(projectId,{expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,episodeId:target.episodeId},target.nativeProjectId,ticket.controller.signal);if(!valid())return;if(value.schemaVersion!==head.schemaVersion||value.episode.id!==target.episodeId)throw new ApiError('BAD_RESPONSE');setContextNavigation(ticket.navigationKey);setSource({projectKey:value.projectKey,projectId:value.projectId,packageId:value.packageId,schemaVersion:value.schemaVersion,snapshotRevision:value.snapshotRevision,writeVersion:value.writeVersion});setEpisode(value.episode);setCatalogs({});setView('scenes');setStale(false);}catch(problem){if(valid())failed(problem);}finally{finish(ticket);}
  };
  const readCatalog=async(query:FormalScriptCatalogQuery,trail:Array<string|undefined>=[undefined],index=0):Promise<void>=>{
    if(!source||!caps?.enabled||stale)return;const ticket=begin();if(!ticket)return;setError('');setCatalogs(previous=>{const next={...previous};delete next[query.collection];return next;});
    try{
      const value=await client.formalScriptCatalog(projectId,query,source.projectId,ticket.controller.signal);if(!current(ticket))return;sameSource(value,source);setCatalogs(previous=>({...previous,[value.collection]:{value,query,trail,index}}));
      if(value.collection==='scenes')setScenePool(previous=>{const map=new Map(previous.map(item=>[item.id,item]));for(const item of value.items)map.set(item.id,item);return [...map.values()];});
      if(value.collection==='lines')setSpeakers(previous=>{const map=new Map(previous.map(item=>[item.id,item]));for(const item of value.items)map.set(item.speaker.id,item.speaker);return [...map.values()];});
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const catalogQuery=(collection:Collection):FormalScriptCatalogQuery|null=>{
    if(!source)return null;if(collection==='episodes')return {...versions(source),collection,limit:20};if(!episode)return null;
    return {...versions(source),collection,episodeId:episode.id,limit:20,...(collection==='beats'&&scene?{sceneId:scene.id}:{}),...(collection==='lines'&&sceneFilter?{sceneId:sceneFilter}:{}),...(collection==='lines'&&speakerFilter?{speakerId:speakerFilter}:{})};
  };
  const openView=(collection:Exclude<Collection,'episodes'>)=>{cancel();clearText();setView(collection);const query=catalogQuery(collection);if(query)void readCatalog(query);};
  const chooseEpisode=(value:Episode)=>{
    if(!source)return;cancel();setEpisode(value);setScene(null);setScenePool([]);setSpeakers([]);setSceneFilter('');setSpeakerFilter('');clearText();setLedgerHeader(null);setLedgerPage(null);setCatalogs(previous=>previous.episodes?{episodes:previous.episodes}:{});setView('scenes');void readCatalog({...versions(source),collection:'scenes',episodeId:value.id,limit:20});
  };
  const chooseScene=(value:Scene)=>{
    if(!source||!episode)return;cancel();setScene(value);setSceneFilter(value.id);setSpeakerFilter('');clearText();setCatalogs(previous=>{const next={...previous};delete next.beats;delete next.lines;return next;});setView('beats');void readCatalog({...versions(source),collection:'beats',episodeId:episode.id,sceneId:value.id,limit:20});
  };
  const readText=async(object:TextObject,field:TextField,cursor:TextCursor={token:undefined,start:0},trail:TextCursor[]=[{token:undefined,start:0}],index=0):Promise<void>=>{
    if(!source||stale)return;const expected=object.fields.find(item=>item.field===field);if(!expected)return;const ticket=begin();if(!ticket)return;setTextObject(object);setTextField(field);setTextPage(null);setError('');
    try{
      const value=await client.formalScriptText(projectId,{...versions(source),episodeId:object.episodeId,collection:object.collection,objectId:object.id,objectVersion:object.version,field,limit:4000,...(cursor.token?{cursor:cursor.token}:{})},source.projectId,ticket.controller.signal);
      if(!current(ticket))return;sameSource(value,source);if(value.total!==expected.total||value.start!==cursor.start)throw new ApiError('BAD_RESPONSE');setTextPage({value,trail,index});
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const readLedger=async(header:LedgerHeader,section:LedgerSection,cursor?:string,trail:Array<string|undefined>=[undefined],index=0):Promise<void>=>{
    if(!source||stale)return;const ticket=begin();if(!ticket)return;setLedgerHeader(header);setLedgerSection(section);setLedgerPage(null);setError('');
    const query:FormalScriptLedgerQuery={...versions(source),episodeId:header.episodeId,snapshotId:header.id,snapshotVersion:header.version,section,limit:20,...(cursor?{cursor}:{})};
    try{
      const value=await client.formalScriptLedger(projectId,query,source.projectId,ticket.controller.signal);if(!current(ticket))return;sameSource(value,source);
      const total=section==='dependencies'?header.dependencyCount:header.counts[section];if(value.total!==total||value.dependenciesState!==header.dependenciesState)throw new ApiError('BAD_RESPONSE');setLedgerPage({value,query,trail,index});
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const navigateCatalog=(page:CatalogView,direction:'previous'|'next')=>{
    const index=direction==='previous'?page.index-1:page.index+1,token=direction==='previous'?page.trail[index]:page.value.nextCursor??undefined;
    if(direction==='next'&&token===undefined)return;const trail=direction==='next'?[...page.trail.slice(0,page.index+1),token]:page.trail;
    const query={...page.query,...(token?{cursor:token}:{})};if(!token)delete query.cursor;void readCatalog(query,trail,index);
  };
  const exportDocument=async(format:'utf8_txt'|'utf8_csv'='utf8_txt')=>{
    if(!source||!episode||stale||busy||!active)return;const csv=format==='utf8_csv',capturedSource=source,capturedEpisode=episode,ticket=begin();if(!ticket)return;setError('');setExportNotice(csv?'正在读取同一正式双版本的完整原生台词本 CSV；全部字节与摘要核对后才提供下载。':'正在读取同一正式双版本的完整原生整集记录；全部字节与摘要核对后才提供下载。');
    try{const{blob,header}=await readFormalScriptDocument(client,projectId,expectedTenantId,expectedUserId,capturedSource,capturedEpisode,ticket.controller.signal,()=>current(ticket),format);if(!current(ticket))return;const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=csv?`formal-line-book-${header.episode.id}-v${header.episode.version}-${header.digest}.csv`:`formal-screenplay-${header.episode.id}-v${header.episode.version}-${header.digest}.txt`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}setExportNotice(`${csv?'完整原生台词本 CSV':'完整原生整集记录'}已交给浏览器下载：${header.episode.sceneCount} 场景／${header.beatCount} 节拍／${header.episode.lineCount} 台词。本次快照锁定台词 ${header.lockedLineCount}，采用／交接证明未加载。`);}catch(problem){if(current(ticket)){setExportNotice('');failed(problem);}}finally{finish(ticket);}
  };
  const episodePage=source?catalogs.episodes:undefined,episodeRows=episodePage?.value.collection==='episodes'?episodePage.value.items:[];
  const visibleCatalog=catalogs[view],catalog=visibleCatalog?.value,disabled=!active||busy||stale;
  const sourceEpoch=epoch.current,sourceViews=useRef({source,episode,catalog});sourceViews.current={source,episode,catalog};
  const sceneText=(value:Scene):TextObject=>({collection:'scenes',id:value.id,version:value.version,episodeId:value.episodeId,label:value.title,fields:[{field:'script_text',total:value.textLength},{field:'start_state',total:value.startStateLength},{field:'end_state',total:value.endStateLength}]});
  const openTrendField=(row:Scene|NativeBeat,collection:'scenes'|'beats')=>{
    if(!onTrendFieldSource||!caps?.enabled||!alive.current||!visible.current||disabled||epoch.current!==sourceEpoch||navigation.current!==navigationKey||sourceViews.current.source!==source||sourceViews.current.episode!==episode||sourceViews.current.catalog!==catalog||!source||!episode||!catalog||catalog.collection!==collection||catalog.episodeId!==episode.id||!catalog.items.some(item=>item===row))return;
    try{
      sameSource(catalog,source);
      onTrendFieldSource(captureTrendFormalSourceReference({version:1,tenantId:expectedTenantId,projectKey:projectId,subjectId:expectedUserId,source:{nativeProjectId:source.projectId,packageId:source.packageId,episodeId:episode.id,expectedSnapshotRevision:source.snapshotRevision,expectedWriteVersion:source.writeVersion,selector:{stage:'screenplay',collection,objectId:row.id,objectVersion:row.version,field:collection==='scenes'?'/script_text':'/summary'},voiceKind:null},sourceStatus:'observed_formal_field'}));
    }catch(problem){failed(problem);}
  };
  const openLineSource=(line:NativeLine,onOpen:Props['onLineDiscussionSource'])=>{
    if(!onOpen||!alive.current||!visible.current||disabled||epoch.current!==sourceEpoch||navigation.current!==navigationKey||sourceViews.current.source!==source||sourceViews.current.episode!==episode||sourceViews.current.catalog!==catalog||!source||!episode||catalog?.collection!=='lines'||!catalog.items.includes(line))return;
    try{onOpen(captureLineCommentNavigationReference({version:1,tenantId:expectedTenantId,projectKey:projectId,subjectId:expectedUserId,source:{nativeProjectId:source.projectId,packageId:source.packageId,episodeId:episode.id,sceneId:line.sceneId,beatId:line.beatId,lineId:line.id,lineVersion:line.version,speakerId:line.speaker.id,kind:line.kind,expectedSnapshotRevision:source.snapshotRevision,expectedWriteVersion:source.writeVersion},sourceStatus:'observed_formal_line'}));}
    catch(problem){setError(problemText(problem));}
  };
  return <section className="formal-script" aria-label="正式剧本与四账"><header className="formal-script-heading"><div><p>CAMERY / NATIVE SCRIPT READER</p><h1>从正式原文，读到四账依据。</h1><span>按原生对象、真实版本与完整分段阅读，保留每一条直接引用。</span></div><div><button type="button" disabled={!active||busy} onClick={()=>{void loadCapabilities();}}>刷新能力</button><button type="button" onClick={()=>{cancel();onOpenVersions();}}>版本与交接证明</button><button type="button" onClick={()=>{cancel();onOpenComments();}}>台词讨论</button></div></header>
    {error&&<p className="formal-script-error" role="alert">{error}</p>}{stale&&<p className="formal-script-warning">旧上下文已失效；需要明确读取新的正式快照与写版本，不能继续沿用旧页。</p>}
    {exportNotice&&<p className="formal-script-export-notice" role="status">{exportNotice}</p>}
    {generationTarget&&<section className="formal-script-next-navigation"><h2>来自多集进度的分集目标</h2><p>原批次 {generationTarget.productionId} · 第 {generationTarget.episodeNumber} 集 · {generationTarget.episodeId}。原编剧运行在下方接受并读取。</p><button type="button" disabled={!active||busy||!caps?.enabled} onClick={()=>{void readGenerationEpisode();}}>明确读取本集当前正式来源（只读）</button><p>这里会重新读取当前双版本，不把旧批次或原运行快照当成当前版本，也不替换已有待处理命令。</p></section>}
    {nextEpisodeNavigation&&<section className="formal-script-next-navigation"><h2>从真实前账带入的下集目标</h2><p>原生项目 {nextEpisodeNavigation.nativeProjectId} · 实际目标分集 {nextEpisodeNavigation.episodeId} · 来源快照 {nextEpisodeNavigation.snapshotRevision}。</p><p>原 ledger candidate {nextEpisodeNavigation.ledgerCandidateId} · 约束窗口 <code>{nextEpisodeNavigation.constraintDigest}</code>。这里是导航地址，不是新稿准备、人审或真人交接确认。</p><button type="button" disabled={!active||busy||!caps?.enabled} onClick={()=>{void readNavigation();}}>明确读取当前版本并选择下集</button><p>需与原快照完全一致；旧人工准备、审稿与分集候选冻结命令仍独立保留，不会自动换成该下集。</p></section>}
    {!caps?<div className="formal-script-empty"><span>01 / 接入能力</span><h2>{busy?'正在读取只读能力…':'等待正式阅读入口'}</h2></div>:!caps.enabled?<div className="formal-script-empty"><span>NATIVE CONTENT</span><h2>正式剧本阅读待接入</h2><p>尚未读取原生目录或四账，不用示例内容替代。</p></div>:<>
      <div className="formal-script-baseline"><button type="button" disabled={!active||busy} onClick={()=>{void baseline();}}>明确读取正式双版本与分集目录</button>{source&&<span>快照 {source.snapshotRevision} / 写版本 {source.writeVersion} · {source.schemaVersion}</span>}<small>只读 project:read · 不改变锁、正文或人工决定</small></div>
      {source&&<details className="formal-script-source"><summary>本次固定原生上下文</summary><Rows rows={[
        ['业务项目',source.projectKey],['原生项目',source.projectId],['原生包',source.packageId],['Schema',source.schemaVersion],['固定双版本',`${source.snapshotRevision}/${source.writeVersion}`],
      ]}/></details>}
      <div className="formal-script-layout"><aside className="formal-script-episodes"><header><h2>分集目录</h2><span>{episodePage?`完整 ${episodePage.value.total} 集`:'尚未读取'}</span></header>{episodeRows.map(value=><button type="button" key={value.id} aria-pressed={episode?.id===value.id} disabled={disabled} onClick={()=>chooseEpisode(value)}><small>原顺序 {value.orderKey} · v{value.version}</small><strong>{value.title}</strong><span>目标 {value.targetSeconds} 秒 · 场景 {value.sceneCount} · 台词 {value.lineCount} · 四账快照 {value.ledgerCount}</span><code>{value.id}</code></button>)}{episodePage&&<Pager index={episodePage.index} next={episodePage.value.nextCursor} disabled={disabled} onPrevious={()=>navigateCatalog(episodePage,'previous')} onNext={()=>navigateCatalog(episodePage,'next')}/>}</aside>
        <section className="formal-script-content">{episode?<><div className="formal-script-episode-heading"><p>EPISODE / {episode.orderKey}</p><h2>{episode.title}</h2><span>目标秒数 {episode.targetSeconds} · v{episode.version} · {episode.id}</span><small>目标秒数是原生创作目标，不是语速推算、录音时长或制作估时。</small><button type="button" disabled={disabled||!source} onClick={()=>{void exportDocument();}}>导出本次原生整集剧本记录 TXT</button><button type="button" disabled={disabled||!source} onClick={()=>{void exportDocument('utf8_csv');}}>导出本次原生台词本 CSV</button></div><div className="formal-script-tabs" role="group" aria-label="正式内容类型">{(['scenes','beats','lines','continuity_snapshots'] as const).map(collection=><button key={collection} type="button" aria-pressed={view===collection} disabled={disabled||collection==='beats'&&!scene} onClick={()=>openView(collection)}>{collectionNames[collection]}</button>)}</div>
          {view==='lines'&&<div className="formal-script-filters"><label>场景<select value={sceneFilter} disabled={disabled} onChange={event=>{cancel();setSceneFilter(event.target.value);clearText();setCatalogs(previous=>{const next={...previous};delete next.lines;return next;});}}><option value="">本分集全部场景</option>{scenePool.map(item=><option key={item.id} value={item.id}>{item.title} · {item.id}</option>)}</select></label><label>说话人 ID<select value={speakerFilter} disabled={disabled} onChange={event=>{cancel();setSpeakerFilter(event.target.value);clearText();setCatalogs(previous=>{const next={...previous};delete next.lines;return next;});}}><option value="">全部说话人</option>{speakers.map(item=><option key={item.id} value={item.id}>{item.name} · {item.id} / v{item.version}</option>)}</select></label><button type="button" disabled={disabled} onClick={()=>{const query=catalogQuery('lines');if(query)void readCatalog(query);}}>读取此范围台词本</button><small>选项只来自本次同分集已经读到的真实场景、台词元数据；按 ID 区分，不合并同名角色。</small></div>}
          {view==='continuity_snapshots'&&source?.schemaVersion!==CONTINUITY_SCHEMA_VERSION&&source?.schemaVersion!==ANCHOR_NATIVE_SCHEMA_VERSION&&<p className="formal-script-warning">这个正式 Schema 没有类型化四账；不会把旧版状态或 legacy 快照冒充 typed ledger。</p>}
          {catalog&&<p className="formal-script-hint">{collectionNames[catalog.collection]} · 完整 {catalog.total} 条 · 本页 {catalog.items.length} 条 · 依原生顺序展示</p>}
          {catalog?.collection==='scenes'&&catalog.items.map(item=><article className="formal-script-card" key={item.id}><header><h3>{item.title}</h3><span>{item.orderKey} / v{item.version}</span></header><Rows rows={[
            ['场景 ID',item.id],['地点名称',item.locationName??'未提供'],['地点 ID',item.locationId??'未指定'],['节拍 / 台词数',`${item.beatCount} / ${item.lineCount}`],['正文 / 开场 / 结束 UTF-16 长度',`${item.textLength} / ${item.startStateLength} / ${item.endStateLength}`],
          ]}/><div className="formal-script-row-actions"><button type="button" disabled={disabled} onClick={()=>{void readText(sceneText(item),'script_text');}}>读取场景原文与状态</button><button type="button" disabled={disabled} onClick={()=>chooseScene(item)}>读取此场景节拍</button>{onTrendFieldSource&&<button type="button" disabled={disabled} onClick={()=>openTrendField(item,'scenes')}>带入场景正文的趋势审阅</button>}</div><Raw value={item}/></article>)}
          {catalog?.collection==='beats'&&catalog.items.map(item=><article className="formal-script-card" key={item.id}><header><h3>{item.kind} · {item.required?'必需节拍':'非必需节拍'}</h3><span>{item.orderKey} / v{item.version}</span></header><Rows rows={[
            ['节拍 ID',item.id],['所属场景',item.sceneId],['摘要长度 / 台词数',`${item.summaryLength} / ${item.lineCount}`],
          ]}/><div className="formal-script-row-actions"><button type="button" disabled={disabled} onClick={()=>{void readText({collection:'beats',id:item.id,version:item.version,episodeId:episode.id,label:`节拍 ${item.id}`,fields:[{field:'summary',total:item.summaryLength}]},'summary');}}>读取完整节拍摘要</button><button type="button" disabled={disabled} onClick={()=>{cancel();clearText();setSceneFilter(item.sceneId);setSpeakerFilter('');setView('lines');if(source)void readCatalog({...versions(source),collection:'lines',episodeId:episode.id,sceneId:item.sceneId,limit:20});}}>读取所在场景台词</button>{onTrendFieldSource&&<button type="button" disabled={disabled} onClick={()=>openTrendField(item,'beats')}>带入节拍摘要的趋势审阅</button>}</div><Raw value={item}/></article>)}
          {catalog?.collection==='lines'&&catalog.items.map(item=><article className="formal-script-card formal-script-line" key={item.id}><header><h3>{voice[item.kind]} · {item.speaker.name}</h3><span>{item.locked?'已锁定':'未锁定'} / v{item.version}</span></header><Rows rows={[
            ['台词 ID / 原顺序',`${item.id} / ${item.orderKey}`],['说话人 ID / 版本',`${item.speaker.id} / v${item.speaker.version}`],['所属场景',item.sceneId],['所属节拍',item.beatId],['台词 / delivery 长度',`${item.textLength} / ${item.deliveryLength}`],['限定表现版本',item.onlyRenditionIds?.join('、')??'未限定'],
          ]}/><div className="formal-script-row-actions">{(['text','delivery'] as const).map(field=><button type="button" key={field} disabled={disabled} onClick={()=>{void readText({collection:'lines',id:item.id,version:item.version,episodeId:episode.id,label:`${voice[item.kind]} · ${item.speaker.name} · ${item.speaker.id}`,fields:[{field:'text',total:item.textLength},{field:'delivery',total:item.deliveryLength}]},field);}}>{field==='text'?'读取原台词':'单独读取 delivery'}</button>)}{onLineDiscussionSource&&<button type="button" disabled={disabled} onClick={()=>openLineSource(item,onLineDiscussionSource)}>带入这条台词的讨论入口</button>}{onTrendLineSource&&<button type="button" disabled={disabled} onClick={()=>openLineSource(item,onTrendLineSource)}>带入这条正式台词的趋势审阅</button>}</div><Raw value={item}/></article>)}
          {catalog?.collection==='continuity_snapshots'&&catalog.items.map(item=><article className="formal-script-card formal-ledger-header" key={item.id}><header><h3>四账快照 v{item.version}</h3><span>{dependencyNames[item.dependenciesState]}</span></header><Rows rows={[
            ['快照 ID',item.id],['所属分集',item.episodeId],['账本记录快照修订',item.recordedSnapshotRevision],['直接依赖数量',item.dependencyCount],['事实 / 知情 / 人物 / 伏笔',`${item.counts.facts} / ${item.counts.knowledge} / ${item.counts.characters} / ${item.counts.threads}`],['采用证明',item.adoptionProof],
          ]}/><p className="formal-script-warning">仅有直接 pin 版本对照，adoptionProof: not_loaded。不能据此认定已采用、可用于下集约束或交接已就绪。</p><button type="button" disabled={disabled} onClick={()=>{cancel();setLedgerPage(null);void readLedger(item,'facts');}}>明确读取这份类型化四账</button><Raw value={item}/></article>)}
          {catalog?.items.length===0&&<p className="formal-script-hint">当前范围没有该类原生记录。</p>}{visibleCatalog&&<Pager index={visibleCatalog.index} next={visibleCatalog.value.nextCursor} disabled={disabled} onPrevious={()=>navigateCatalog(visibleCatalog,'previous')} onNext={()=>navigateCatalog(visibleCatalog,'next')}/>} 
          {textObject&&<section className="formal-script-text"><header><div><p>NATIVE TEXT / {textObject.collection}</p><h3>{textObject.label}</h3></div><label>字段<select value={textField} disabled={disabled} onChange={event=>{cancel();setTextPage(null);void readText(textObject,event.target.value as TextField);}}>{textObject.fields.map(item=><option key={item.field} value={item.field}>{fieldNames[item.field]} · {item.total} UTF-16</option>)}</select></label></header><p className="formal-script-hint">{textObject.id} / v{textObject.version} · {fieldNames[textField]}</p>{textPage?<><p className="formal-script-text-range">UTF-16 [{textPage.value.start}, {textPage.value.end}) / 全字段 {textPage.value.total} · 本段 {textPage.value.text.length} 单元</p><pre className="formal-script-manuscript">{textPage.value.text||'（原字段为空）'}</pre><p className="formal-script-hint">{textPage.value.start===0&&textPage.value.end===textPage.value.total?'本次响应包含这个字段的完整原文。':textPage.value.nextCursor?'本段不是全文；后续内容需按服务端游标继续读取。':'已到字段末尾；当前仅显示最后这个分段，不代表展示过前面所有原文。'}</p><Pager index={textPage.index} next={textPage.value.nextCursor} disabled={disabled} onPrevious={()=>{const index=textPage.index-1,cursor=textPage.trail[index];if(cursor)void readText(textObject,textField,cursor,textPage.trail,index);}} onNext={()=>{const token=textPage.value.nextCursor;if(token){const cursor={token,start:textPage.value.end};void readText(textObject,textField,cursor,[...textPage.trail.slice(0,textPage.index+1),cursor],textPage.index+1);}}}/></>:<p className="formal-script-hint">{busy?'正在读取原字段分段…':'该段尚未取得可靠响应，请重新选择字段读取。'}</p>}</section>}
          {view==='continuity_snapshots'&&ledgerHeader&&<section className="formal-script-ledger"><header><h3>已选快照 {ledgerHeader.id} / v{ledgerHeader.version}</h3><span>记录修订 {ledgerHeader.recordedSnapshotRevision}</span></header><p className="formal-script-warning">{dependencyNames[ledgerHeader.dependenciesState]}，只针对直接 pin；采用事务证明仍为 not_loaded。</p><button type="button" onClick={()=>{cancel();onOpenVersions();}}>前往版本与交接页核对真实采用证明</button><div className="formal-script-tabs" role="group" aria-label="四账分区">{(Object.keys(ledgerNames) as LedgerSection[]).map(target=><button type="button" key={target} aria-pressed={ledgerSection===target} disabled={disabled} onClick={()=>{cancel();setLedgerPage(null);void readLedger(ledgerHeader,target);}}>{ledgerNames[target]}</button>)}</div>{ledgerPage?<><p className="formal-script-hint">{ledgerNames[ledgerPage.value.section]} · 完整 {ledgerPage.value.total} 行 · 本页 {ledgerPage.value.items.length} 行 · 固定双版本 {ledgerPage.value.snapshotRevision}/{ledgerPage.value.writeVersion}</p><LedgerRows value={ledgerPage.value}/><Pager index={ledgerPage.index} next={ledgerPage.value.nextCursor} disabled={disabled} onPrevious={()=>{const index=ledgerPage.index-1,token=ledgerPage.trail[index];void readLedger(ledgerHeader,ledgerSection,token,ledgerPage.trail,index);}} onNext={()=>{const token=ledgerPage.value.nextCursor;if(token)void readLedger(ledgerHeader,ledgerSection,token,[...ledgerPage.trail.slice(0,ledgerPage.index+1),token],ledgerPage.index+1);}}/></>:<p className="formal-script-hint">分区尚未取得可靠响应。</p>}</section>}
        </>:<div className="formal-script-empty"><span>02 / 正式原生阅读</span><h2>选择一集，开始阅读。</h2><p>只有真实分集目录提供的条目会出现在这里。长正文按游标分段，不用首段冒充全文。</p></div>}</section>
      </div>
    </>}
    <ScreenplayRecordsPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} active={active} {...(incomingGeneration?{incomingGeneration}:{})} {...(incomingRecord?{incomingRecord}:{})} {...(onQualitySource?{onQualitySource}:{})} {...(onComplianceSource?{onComplianceSource}:{})} nativeProjectId={source?.projectId??null} episodeId={episode?.id??null} sourceSnapshotRevision={source?.snapshotRevision??null} sourceWriteVersion={source?.writeVersion??null} initialPreparePending={initialPreparePending} onPreparePendingChange={onPreparePendingChange} initialFinalizationPending={initialFinalizationPending} onFinalizationPendingChange={onFinalizationPendingChange} initialGenerationDeliveryPending={initialGenerationDeliveryPending} onGenerationDeliveryPendingChange={onGenerationDeliveryPendingChange} initialLaunchPending={initialLaunchPending} onLaunchPendingChange={onLaunchPendingChange} onOpenNativeCandidate={onOpenNativeCandidate} onFailure={onFailure} onScreenplayReviewPendingChange={onScreenplayReviewPendingChange}/>
    <footer className="formal-script-footer"><span>CAMERY / FORMAL SCRIPT</span><span>原生顺序 · 完整分段 · 四账直接 pin 对照</span></footer>
  </section>;
}
