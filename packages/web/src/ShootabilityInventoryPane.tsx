import {useEffect,useRef,useState} from 'react';
import type {ShootabilityInventoryKind,ShootabilityInventoryPage,ShootabilityReport} from '@camery/ir/shootability';
import {ApiError,type ApiClient} from './api.js';
import './shootability-inventory.css';

interface Props{client:ApiClient;generation:number;projectId:string;report:ShootabilityReport;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onStale:()=>void}
interface Position{token:string|undefined;start:number;ids:string[]}
interface View{page:ShootabilityInventoryPage;trail:Position[];index:number}
const kinds:ShootabilityInventoryKind[]=['episodes','scenes','characters','locations','appearances','scenesWithoutLocation'];
const names:Record<ShootabilityInventoryKind,string>={episodes:'分集',scenes:'场次',characters:'角色',locations:'地点',appearances:'造型',scenesWithoutLocation:'未关联地点的场次'};
const collectionNames={episodes:'分集',scenes:'场景',characters:'角色',locations:'地点',appearances:'造型'};

export function ShootabilityInventoryPane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.report!==props.report)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <InventorySession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function InventorySession(props:Props&{bindingCurrent:()=>boolean}){
  const[view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<View|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(kind:ShootabilityInventoryKind,position?:Position,trail:Position[]=[],index=0,previous?:View){
    if(!allowed()||controller.current!==null||previous&&loaded.current!==previous)return;
    const captured=latest.current,source=captured.report.source,abort=new AbortController(),job=++epoch.current;controller.current=abort;setBusy(true);setError('');
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const page=await captured.client.shootabilityInventory(captured.projectId,{nativeProjectId:source.projectId,packageId:source.packageId,expectedSnapshotRevision:source.snapshotRevision,expectedWriteVersion:source.writeVersion,...(captured.report.scope.kind==='episode'?{episodeId:captured.report.scope.episodeId}:{}),kind,limit:20,...(position?.token?{cursor:position.token}:{})},abort.signal);if(!current())return;
      const positions=position?trail:[{token:undefined,start:0,ids:[]}],earlierIds=new Set(positions.slice(0,index).flatMap(item=>item.ids));
      if(page.source.schemaVersion!==source.schemaVersion||page.total!==captured.report.inventory[kind]||page.start!==(position?.start??0)||previous&&page.total!==previous.page.total||page.items.some(item=>earlierIds.has(item.id))||page.nextCursor!==null&&positions.slice(0,index+1).some(item=>item.token===page.nextCursor))throw new ApiError('BAD_RESPONSE');
      const next={page,trail:positions.map((item,at)=>at===index?{...item,ids:page.items.map(row=>row.id)}:item),index};loaded.current=next;setView(next);
    }catch(problem){
      if(!current())return;const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      const stale=['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','BAD_RESPONSE'].includes(code);
      setError(stale?'资源清单与原画像来源不再一致，请刷新正式源后重新读取。':'本次资源清单未读到；已有清单仍保留其原范围，可明确重试。');
      if(stale){loaded.current=null;setView(null);latest.current.onStale();}
      if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  const disabled=!props.active||props.blocked||busy,page=view?.page;
  return <section className="shoot-resource-desk" aria-label="正式资源数量与清单"><div className="shoot-inventory">{kinds.map(kind=><article key={kind}><span>{names[kind]}</span><strong>{props.report.inventory[kind]}</strong><button type="button" disabled={disabled} aria-pressed={page?.kind===kind} onClick={()=>{void read(kind);}}>查看清单</button></article>)}</div>
    {busy&&<p role="status">正在读取原版本资源… <button type="button" onClick={cancel}>停止本次读取</button></p>}{error&&<p className="shoot-notice warning" role="alert">{error}</p>}
    {page&&view&&!props.blocked&&<div className="shoot-resource-list"><header><div><p className="shoot-eyebrow">FORMAL INVENTORY / {page.kind}</p><h2>{names[page.kind]} · 原版本清单</h2></div><p>r{page.source.snapshotRevision} / w{page.source.writeVersion}<br/>{page.total?`第 ${page.start+1}–${page.end} 项，共 ${page.total} 项`:'此范围没有已登记对象'}</p></header><p className="shoot-caption">按对象 ID 排序，列表顺序不代表剧本顺序。这里只列已登记的正式对象，不代表全部制作资源或实际成本。</p>
      {page.items.length>0&&<ol start={page.start+1}>{page.items.map(item=><li key={item.id}><div><span>{collectionNames[item.collection]} · v{item.version}</span><h3>{item.label||'（名称为空）'}{item.labelTruncated&&'…'}</h3>{item.labelTruncated&&<p>名称预览 {item.label.length} / {item.labelLength} 个 UTF-16 单位，未展示完整名称。</p>}</div><dl><div><dt>对象</dt><dd>{item.id}</dd></div>{item.episodeId&&<div><dt>所属分集</dt><dd>{item.episodeId}</dd></div>}{item.collection==='scenes'&&<div><dt>关联地点</dt><dd>{item.locationId??'未关联地点'}</dd></div>}</dl></li>)}</ol>}
      <nav aria-label="正式资源清单分页"><button type="button" disabled={disabled||view.index===0} onClick={()=>{const index=view.index-1,position=view.trail[index];if(position)void read(page.kind,position,view.trail,index,view);}}>上一页</button><span>第 {view.index+1} 页 · 每页最多 20 项</span><button type="button" disabled={disabled||page.nextCursor===null} onClick={()=>{if(page.nextCursor){const position={token:page.nextCursor,start:page.end,ids:[]};void read(page.kind,position,[...view.trail.slice(0,view.index+1),position],view.index+1,view);}}}>下一页</button><button type="button" disabled={busy} onClick={()=>{loaded.current=null;setView(null);setError('');}}>收起清单</button></nav>
    </div>}
  </section>;
}
