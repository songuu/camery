import {useEffect,useRef,useState} from 'react';
import type {WorkbenchState} from '@camery/ir/workbench';
import {ApiClient,ApiError} from './api.js';
import {sameAnchorHead} from './anchor-native-catalog.js';
import {captureSceneAnchorPage,captureSceneLocationPage,captureSceneAnchorChoice,SCENE_ANCHOR_PAGE_SIZE,SCENE_ANCHOR_LOCATION_PAGES,SCENE_ANCHOR_SPOT_LIMIT,type SceneAnchorChoice,type SceneAnchorScene,type SceneAnchorLocation} from './scene-anchor-source.js';

interface Props{client:ApiClient;projectId:string;head:WorkbenchState;active:boolean;blocked:boolean;onSelect:(choice:SceneAnchorChoice)=>void}
type ScenePage=ReturnType<typeof captureSceneAnchorPage>&{epoch:number;cursors:Array<string|undefined>;index:number};
type Selected={epoch:number;head:WorkbenchState;scene:SceneAnchorScene;location:SceneAnchorLocation};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({CONFLICT:'正式双版本已变化。原稿保留，请重新选择编辑基线后读取。',SNAPSHOT_STALE:'场次快照已变化，未更新原稿或自动换版本。',BAD_RESPONSE:'来源响应与本次场次、地点或版本不一致。',NOT_FOUND:'所选场次没有可用的正式地点记录。',INPUT_LIMIT:'完整地点或站位超过本次读取范围，没有截断为可选来源。',SCHEMA_UPGRADE_REQUIRED:'请先采用 v09 项目升级。'} as Record<string,string>)[code]??'本次读取没有完成，原编辑稿保留。';}

/** Read-only current-source picker. No draft changes occur until the explicit apply button. */
export function SceneAnchorSourcePicker({client,projectId,head,active,blocked,onSelect}:Props){
  const key=JSON.stringify([projectId,head.projectKey,head.projectId,head.schemaVersion,head.snapshotRevision,head.writeVersion,head.actorId,active,blocked]);
  const binding=useRef({key,client,epoch:0,active,blocked});if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active,blocked};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null);
  const [page,setPage]=useState<ScenePage|null>(null),[selected,setSelected]=useState<Selected|null>(null),[from,setFrom]=useState(''),[to,setTo]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<{epoch:number;text:string}|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setPage(null);setSelected(null);setFrom('');setTo('');setError(null);},[epoch]);
  function begin(){
    if(!active||blocked||operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active||binding.current.blocked)return null;
    const ticket={epoch,controller:new AbortController()};operation.current=ticket;setBusy(true);setError(null);return ticket;
  }
  function current(ticket:NonNullable<ReturnType<typeof begin>>){return alive.current&&operation.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.client===client&&binding.current.active&&!binding.current.blocked&&!ticket.controller.signal.aborted;}
  function finish(ticket:NonNullable<ReturnType<typeof begin>>){if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  async function assertHead(ticket:NonNullable<ReturnType<typeof begin>>){
    const actual=await client.getWorkbenchState(projectId,ticket.controller.signal);
    if(!current(ticket))return false;
    if(projectId!==head.projectKey||!sameAnchorHead(head,actual))throw new ApiError('CONFLICT');return true;
  }
  async function load(cursor?:string,cursors:Array<string|undefined>=[undefined],index=0){
    const ticket=begin();if(!ticket)return;
    try{
      if(!await assertHead(ticket))return;
      if(cursor&&(!page||page.epoch!==epoch||!sameAnchorHead(page.head,head)))throw new ApiError('CONFLICT');
      const response=await client.readWorkbenchSnapshot(projectId,{collection:'scenes',expectedRevision:head.snapshotRevision,limit:SCENE_ANCHOR_PAGE_SIZE,...(cursor?{cursor}:{})},ticket.controller.signal);if(!current(ticket))return;
      const value=captureSceneAnchorPage(response,head);if(cursor&&page&&page.total!==value.total)throw new ApiError('BAD_RESPONSE');
      setPage({...value,epoch,cursors,index});
    }catch(problem){if(current(ticket))setError({epoch,text:message(problem)});}finally{finish(ticket);}
  }
  async function choose(scene:SceneAnchorScene){
    if(!scene.location_id)return;const ticket=begin();if(!ticket)return;
    try{
      if(!await assertHead(ticket))return;
      let cursor:string|undefined,total:number|undefined;const cursors=new Set<string>(),ids=new Set<string>();let location:SceneAnchorLocation|undefined;
      for(let index=0;index<SCENE_ANCHOR_LOCATION_PAGES;index++){
        const response=await client.readWorkbenchSnapshot(projectId,{collection:'locations',sceneId:scene.id,expectedRevision:head.snapshotRevision,limit:SCENE_ANCHOR_PAGE_SIZE,...(cursor?{cursor}:{})},ticket.controller.signal);if(!current(ticket))return;
        const value=captureSceneLocationPage(response,head,scene.id);if(total!==undefined&&total!==value.total)throw new ApiError('BAD_RESPONSE');total=value.total;
        for(const row of value.rows){if(ids.has(row.id))throw new ApiError('BAD_RESPONSE');ids.add(row.id);if(row.id===scene.location_id)location=row;}
        if(ids.size>total)throw new ApiError('BAD_RESPONSE');
        if(location)break;
        if(!value.nextCursor){if(ids.size!==total)throw new ApiError('BAD_RESPONSE');throw new ApiError('NOT_FOUND');}
        if(cursors.has(value.nextCursor))throw new ApiError('BAD_RESPONSE');cursors.add(value.nextCursor);cursor=value.nextCursor;
      }
      if(!location)throw new ApiError('INPUT_LIMIT');
      if(location.spots.length>SCENE_ANCHOR_SPOT_LIMIT)throw new ApiError('INPUT_LIMIT');
      setSelected({epoch,head,scene,location});setFrom('');setTo('');
    }catch(problem){if(current(ticket))setError({epoch,text:message(problem)});}finally{finish(ticket);}
  }
  const visible=active&&page?.epoch===epoch?page:null,choice=active&&selected?.epoch===epoch?selected:null,disabled=!active||blocked||busy;
  function apply(){
    if(disabled||operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active||binding.current.blocked||!choice||!from||!to||from===to)return;
    try{onSelect(captureSceneAnchorChoice({...choice,fromSpotId:from,toSpotId:to}));setError(null);}catch(problem){setError({epoch,text:message(problem)});}
  }
  return <section className="scene-anchor-source-picker" aria-label="正式场景来源选择"><h5>从正式场次选择来源</h5><p>固定快照／写版本 {head.snapshotRevision}/{head.writeVersion}。先选择场次，再从其正式地点选择轴线两端；读取不改原稿。</p><button type="button" disabled={disabled} onClick={()=>{void load();}}>读取正式场次第一页</button>
    {visible&&<><p>正式场次共 {visible.total} 项，本页 {visible.rows.length} 项。</p><ul className="anchor-native-directory">{visible.rows.map(scene=><li key={scene.id}><div><strong>{scene.title} · v{scene.version}</strong><code>{scene.id}</code><p>{scene.location_id?'已声明正式地点':'尚未指定地点，请先编辑正式场次。'}</p></div><button type="button" disabled={disabled||!scene.location_id} onClick={()=>{void choose(scene);}}>读取此场地点与站位</button></li>)}</ul>{visible.rows.length===0&&<p>当前正式项目没有场次，没有填入示例。</p>}<nav aria-label="场景来源分页"><button type="button" disabled={disabled||visible.index===0} onClick={()=>{const index=visible.index-1;void load(visible.cursors[index],visible.cursors.slice(0,index+1),index);}}>上一页</button><span>第 {visible.index+1} 页</span><button type="button" disabled={disabled||!visible.nextCursor} onClick={()=>{const cursor=visible.nextCursor;if(cursor)void load(cursor,[...visible.cursors,cursor],visible.index+1);}}>下一页</button></nav></>}
    {choice&&<fieldset disabled={disabled}><legend>{choice.scene.title} → {choice.location.name}</legend><p>场次 v{choice.scene.version} · 地点 v{choice.location.version} · 完整站位 {choice.location.spots.length} 项。</p><details><summary>完整地点说明与确切来源</summary><p>{choice.location.description}</p><p>场次 <code>{choice.scene.id}</code> · 地点 <code>{choice.location.id}</code></p>{choice.location.lighting_sentence&&<p>地点已有光线描述：{choice.location.lighting_sentence}</p>}</details><label>轴线起点<select value={from} onChange={event=>setFrom(event.target.value)}><option value="">明确选择起点</option>{choice.location.spots.map(spot=><option key={spot.id} value={spot.id} disabled={spot.id===to}>{spot.label} · {spot.id}</option>)}</select></label><label>轴线终点<select value={to} onChange={event=>setTo(event.target.value)}><option value="">明确选择终点</option>{choice.location.spots.map(spot=><option key={spot.id} value={spot.id} disabled={spot.id===from}>{spot.label} · {spot.id}</option>)}</select></label>{choice.location.spots.length<2&&<p>地点尚无两个不同站位，请先补充正式地点；没有生成虚拟端点。</p>}<button type="button" disabled={!from||!to||from===to} onClick={apply}>明确应用场次、地点版本和两个端点</button><p>应用会保留原轴线说明和光线句，请按新来源核对；没有提交或采用候选。</p></fieldset>}
    {busy&&<p role="status">正在读取同一基线的正式来源…</p>}{active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}
  </section>;
}
