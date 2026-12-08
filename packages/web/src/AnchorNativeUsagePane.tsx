import {useEffect,useRef,useState} from 'react';
import {StableId} from '@camery/ir';
import type {AnchorUsagePage,AnchorUsageQuery,AnchorUsageObservation} from '@camery/ir/anchor-native-usage';
import type {WorkbenchState} from '@camery/ir/workbench';
import {ApiClient,ApiError} from './api.js';
import {sameAnchorHead} from './anchor-native-catalog.js';

interface Props{client:ApiClient;projectId:string;rootId:string;rootVersion:number;head:WorkbenchState;active:boolean;blocked:boolean;candidateHint:string|null}
type Page={value:AnchorUsagePage;query:AnchorUsageQuery;cursors:Array<string|undefined>;index:number};
const kinds={anchors:'根锚点',anchor_views:'派生视图',anchor_bindings:'取用绑定',panels:'关键帧',shots:'镜头',scenes:'场次',locations:'地点',characters:'角色',assets:'资产'};
const changes={usage:'已声明使用路径',introduced:'候选引入路径',removed:'候选移除路径',became_stale:'将新增不一致引用',restored:'引用将恢复一致',stale_reasons_changed:'不一致引用发生变化',usage_role_changed:'当前／历史使用角色变化'};
function Side({value,title}:{value:AnchorUsageObservation|null;title:string}){
  return <section><h5>{title}</h5>{value?<><p>{value.label} · {kinds[value.node.collection]} <code>{value.node.id} / v{value.node.version}</code></p><p>{value.currentObjectHead?'该侧头版本':'该侧历史版本'} · {value.currentUsage?'该侧当前使用路径':'该侧历史使用路径'} · {value.proposed?'候选拟议新记录，未采用':'原生已存记录'} · 声明快照 {value.declaredAt}</p><p>固定的根版本：{value.rootVersions.map(version=>`v${version}`).join('、')}</p>{value.via.length>0&&<><p>通过原版本路径：</p><ul>{value.via.map(pin=><li key={`${pin.collection}:${pin.id}:${pin.version}`}><code>{kinds[pin.collection]} {pin.id} / v{pin.version}</code></li>)}</ul></>}<p>该侧不一致引用：{value.stale.length}</p><ul>{value.stale.map(({pin,currentVersion})=><li key={`${pin.collection}:${pin.id}:${pin.version}`}><code>{kinds[pin.collection]} {pin.id} / v{pin.version}</code> · 该侧头版本 {currentVersion??'不存在'}</li>)}</ul></>:<p>这一侧没有该声明路径。</p>}</section>;
}
export function AnchorNativeUsagePane({client,projectId,rootId,rootVersion,head,active,blocked,candidateHint}:Props){
  const [section,setSection]=useState<AnchorUsageQuery['section']>('current'),[candidateId,setCandidateId]=useState('');
  const [page,setPage]=useState<Page|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const serial=useRef(0),controller=useRef<AbortController|null>(null),inFlight=useRef(false),alive=useRef(true);
  const latest=useRef({client,projectId,rootId,rootVersion,head,active,blocked});latest.current={client,projectId,rootId,rootVersion,head,active,blocked};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;serial.current++;controller.current?.abort();};},[]);
  useEffect(()=>{serial.current++;controller.current?.abort();inFlight.current=false;setBusy(false);},[section,candidateId,active,blocked]);
  async function read(query:AnchorUsageQuery,cursors:Array<string|undefined>=[undefined],index=0){
    if(!latest.current.active||latest.current.blocked||inFlight.current)return;
    const ticket={serial:++serial.current,client,projectId,rootId,rootVersion,head,controller:new AbortController()};controller.current?.abort();controller.current=ticket.controller;inFlight.current=true;setBusy(true);setError('');
    const current=()=>alive.current&&ticket.serial===serial.current&&latest.current.client===ticket.client&&latest.current.projectId===ticket.projectId&&latest.current.rootId===ticket.rootId&&latest.current.rootVersion===ticket.rootVersion&&latest.current.head===ticket.head&&latest.current.active&&!latest.current.blocked&&!ticket.controller.signal.aborted;
    try{
      const actual=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!current())return;if(!sameAnchorHead(actual,head))throw new ApiError('CONFLICT');
      const value=await client.readAnchorUsage(projectId,query,ticket.controller.signal);if(!current())return;
      if(value.projectId!==head.projectId||value.snapshotRevision!==head.snapshotRevision||value.writeVersion!==head.writeVersion||value.root.id!==rootId||value.root.version!==rootVersion)throw new ApiError('BAD_RESPONSE');
      setPage({value,query,cursors,index});
    }catch(problem){if(current()){const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='CONFLICT'||code==='SNAPSHOT_STALE'||code==='WRITE_VERSION_CONFLICT'?'正式双版本或候选基线已变化，旧结果保留，请回目录明确重读。':code==='INPUT_LIMIT'?'完整原生引用图超过处理预算，没有把截断图当作完整计数。':code==='NOT_FOUND'?'确切根版本或实际活动候选不存在。':'未取得可靠使用／影响结果，已有结果保留。');}}
    finally{if(ticket.serial===serial.current&&alive.current){inFlight.current=false;setBusy(false);}}
  }
  function first(){
    const selected=candidateId.trim();if(section==='impact'&&!StableId.safeParse(selected).success){setError('影响预览需要实际已保存候选的完整 ID。');return;}
    void read({rootId,rootVersion,section,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,limit:20,...(section==='impact'?{candidateId:selected}:{})});
  }
  const sameSelection=page?.query.section===section&&(section!=='impact'||page.query.candidateId===candidateId.trim());
  return <section className="anchor-native-usage"><h4>完整原生使用与影响</h4><p>根 {rootId} / v{rootVersion} · 固定快照／写版本 {head.snapshotRevision}/{head.writeVersion}。计数由完整受界原生历史计算，失败时不返回截断图。</p><div className="anchor-native-actions"><label>阅读内容<select value={section} disabled={!active||busy||blocked} onChange={event=>{if(event.target.value==='current'||event.target.value==='history'||event.target.value==='impact')setSection(event.target.value);}}><option value="current">所选根版本的当前使用</option><option value="history">所选根版本的历史路径</option><option value="impact">实际候选的间接影响</option></select></label>{section==='impact'&&<label>实际已保存的活动候选 ID<input value={candidateId} maxLength={26} disabled={!active||busy||blocked} onChange={event=>setCandidateId(event.target.value)}/></label>}{candidateHint&&<button type="button" disabled={!active||busy||blocked} onClick={()=>{setCandidateId(candidateHint);setSection('impact');}}>带入工作区实际候选 ID，尚不读取</button>}<button type="button" disabled={!active||busy||blocked} onClick={first}>明确读取完整计数与第一页</button></div>
    {page&&<><p>已读：{page.value.section} · 原生项目 {page.value.projectId} · {page.value.snapshotRevision}/{page.value.writeVersion}{page.value.candidate?` · 候选 ${page.value.candidate.id}，拟议快照 ${page.value.candidate.previewRevision}，未采用`:''}</p><dl className="anchor-native-usage-counts">{(['anchor_views','anchor_bindings','panels','shots'] as const).map(kind=><div key={kind}><dt>{kinds[kind]} · 不同对象版本</dt><dd>当前 {page.value.summary.current[kind]} · 历史路径涉及 {page.value.summary.historical[kind]}</dd></div>)}</dl><p>当前路径 {page.value.summary.currentPaths} · 历史路径 {page.value.summary.historicalPaths} · 候选变化路径 {page.value.summary.impactPaths}。同一对象可有多条路径；同一对象版本也可能同时存在当前和历史取用，不将两组相加当作总对象数。</p><p>当前覆盖完整受界声明；历史只计类型化原生记录。项目旧版未类型化镜头记录排除 {page.value.summary.legacyShotRecordsExcluded}；无法证明声明时点所属镜头的历史路径 {page.value.summary.unresolvedHistoricalOwners}，未补造镜头版本。</p>{page.value.section==='impact'&&<p>影响针对同一根 ID 的全部固定版本路径；使用汇总仍针对所选 v{rootVersion}。候选侧只表达拟议状态，不执行采用、改绑或生成。</p>}
      {page.value.items.map(item=><details key={item.key}><summary>{changes[item.change]} · {kinds[(item.after??item.before)!.node.collection]} {(item.after??item.before)!.node.id} / v{(item.after??item.before)!.node.version}</summary><Side value={item.before} title="正式侧"/>{page.value.section==='impact'&&<Side value={item.after} title="候选侧，未采用"/>}</details>)}{page.value.items.length===0&&<p>此节没有符合条件的声明路径，没有生成示例影响。</p>}<nav aria-label="原生使用／影响分页"><button type="button" disabled={!active||busy||blocked||!sameSelection||page.index===0} onClick={()=>{const index=page.index-1,cursor=page.cursors[index];void read({...page.query,...(cursor?{cursor}:{cursor:undefined})},page.cursors.slice(0,index+1),index);}}>上一页</button><span>第 {page.index+1} 页 · 本节共 {page.value.total} 条路径</span><button type="button" disabled={!active||busy||blocked||!sameSelection||!page.value.nextCursor} onClick={()=>{const cursor=page.value.nextCursor;if(cursor)void read({...page.query,cursor},[...page.cursors,cursor],page.index+1);}}>下一页</button></nav>
    </>}{busy&&<p role="status">正在读取完整原生引用计数与确切路径…</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}<p>媒体文件与原采用证明未加载；没有模型请求或费用估算。</p>
  </section>;
}
