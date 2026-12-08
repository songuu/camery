import {useEffect,useRef,useState} from 'react';
import type {AnchorCastingCatalog,AnchorCastingProfileEntry} from '@camery/ir/anchor-casting';
import {anchorSourceKey,type AnchorSourcePin} from '@camery/ir/anchor-native-retention';
import type {WorkbenchState} from '@camery/ir/workbench';
import {ApiClient,ApiError} from './api.js';
import {AnchorCastingCatalogPane,formatCastingAmount} from './AnchorCastingCatalogPane.js';
import {captureAnchorCatalogPage,captureAnchorCatalogHistory,sameAnchorHead,type AnchorCatalogPage,type AnchorCatalogRow,type AnchorCatalogHistory,type NativeAnchor} from './anchor-native-catalog.js';
import {captureCastingPending,castingBudgetMicros,castingSeeds,type CastingPending,type CastingPendingScope} from './anchor-casting-pending.js';
import {newAnchorId} from './anchor-library-file.js';
import {CastingAppearancePicker,type CastingAppearanceChoice} from './CastingAppearancePicker.js';

interface Props{client:ApiClient;scope:CastingPendingScope;active:boolean;blocked:boolean;onFreeze:(entry:CastingPending)=>void}
type TargetRow=Extract<AnchorCatalogRow,{collection:'anchors'|'anchor_views'}>;
type Target={head:WorkbenchState;row:TargetRow};
type Style={head:WorkbenchState;root:NativeAnchor;fromHistory:boolean};
type Page={value:AnchorCatalogPage;cursors:Array<string|undefined>;index:number};
type History={value:AnchorCatalogHistory;cursors:Array<string|undefined>;before:Array<number|undefined>;index:number};
function message(error:unknown):string{const code=error instanceof ApiError?error.code:'UNKNOWN';return ({CONFLICT:'所选来源或配置已变化，请明确重新选择；没有替换原稿。',SCHEMA_UPGRADE_REQUIRED:'试镜需要已采用的 v0.9 正式项目。',FORBIDDEN:'当前身份不能准备这份试镜。',SOURCE_POLICY_MISSING:'所选模式不支持这些要求，或宿主未开放新准备。',INPUT_LIMIT:'完整内容超过预算，没有截断。',BAD_RESPONSE:'返回内容与所选来源不一致，不能继续。',INVALID_REQUEST:'请核对种子、预算、尺寸和保留来源；正式造型图像还须选择派生视图及根参考图配置。'} as Record<string,string>)[code]??'本次读取或冻结未完成，请保留当前编辑内容。';}
function ratio(width:number,height:number):string{let a=width,b=height;while(b){const r=a%b;a=b;b=r;}return `${width/a}:${height/a}`;}

/** All target rows come from exact native pages; saving and uncertain-result ownership live in the unkeyed parent. */
export function AnchorCastingEditor({client,scope,active,blocked,onFreeze}:Props){
  const [collection,setCollection]=useState<'anchors'|'anchor_views'>('anchors'),[page,setPage]=useState<Page|null>(null),[inspect,setInspect]=useState<Target|null>(null),[history,setHistory]=useState<History|null>(null);
  const [target,setTarget]=useState<Target|null>(null),[style,setStyle]=useState<Style|null>(null),[profile,setProfile]=useState<{catalog:AnchorCastingCatalog;entry:AnchorCastingProfileEntry}|null>(null);
  const [appearanceMode,setAppearanceMode]=useState(false),[appearance,setAppearance]=useState<CastingAppearanceChoice|null>(null);
  const [size,setSize]=useState(''),[seeds,setSeeds]=useState(''),[notes,setNotes]=useState(''),[currency,setCurrency]=useState(''),[budget,setBudget]=useState(''),[retained,setRetained]=useState<string[]>([]),[reason,setReason]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');const revision=useRef(0),serial=useRef(0),controller=useRef<AbortController|null>(null),alive=useRef(false),inFlight=useRef(false);
  const key=JSON.stringify([scope,active,blocked]),binding=useRef({key,client,epoch:0,active,blocked});if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active,blocked};const epoch=binding.current.epoch;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;serial.current++;controller.current?.abort();};},[]);
  useEffect(()=>{serial.current++;controller.current?.abort();inFlight.current=false;setBusy(false);},[epoch]);
  function edit(action:()=>void,pinsChanged=false){if(!binding.current.active||binding.current.blocked||inFlight.current)return;revision.current++;setError('');if(pinsChanged)setRetained([]);action();}
  function begin(){if(!binding.current.active||binding.current.blocked||inFlight.current)return null;const ticket={epoch,client,serial:++serial.current,revision:revision.current,controller:new AbortController()};controller.current?.abort();controller.current=ticket.controller;inFlight.current=true;setBusy(true);setError('');return ticket;}
  function current(ticket:NonNullable<ReturnType<typeof begin>>){return alive.current&&binding.current.epoch===ticket.epoch&&binding.current.client===ticket.client&&serial.current===ticket.serial&&binding.current.active&&!binding.current.blocked&&!ticket.controller.signal.aborted;}
  function finish(ticket:NonNullable<ReturnType<typeof begin>>){if(current(ticket)){inFlight.current=false;setBusy(false);}}
  async function load(kind:'anchors'|'anchor_views',cursor?:string,cursors:Array<string|undefined>=[undefined],index=0){
    const ticket=begin();if(!ticket)return;
    try{const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!current(ticket))return;if(cursor&&(!page||page.value.collection!==kind||!sameAnchorHead(page.value.head,head)))throw new ApiError('CONFLICT');
      const value=captureAnchorCatalogPage(await client.readWorkbenchSnapshot(scope.projectId,{collection:kind,expectedRevision:head.snapshotRevision,limit:20,...(cursor?{cursor}:{})},ticket.controller.signal),head,kind);if(!current(ticket))return;
      setPage({value,cursors,index});setCollection(kind);setInspect(null);setHistory(null);
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function loadHistory(cursor?:string,cursors:Array<string|undefined>=[undefined],before:Array<number|undefined>=[undefined],index=0){
    const original=inspect;if(!original||original.row.collection!=='anchors')return;const ticket=begin();if(!ticket)return;
    try{const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!current(ticket))return;if(!sameAnchorHead(head,original.head))throw new ApiError('CONFLICT');
      const value=captureAnchorCatalogHistory(await client.readWorkbenchObjectHistory(scope.projectId,'anchors',original.row.value.id,{expectedRevision:head.snapshotRevision,limit:10,...(cursor?{cursor}:{})},ticket.controller.signal),head,'anchors',original.row.value.id,before[index]);if(current(ticket))setHistory({value,cursors,before,index});
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  const rootPin=target?(target.row.collection==='anchors'?{id:target.row.value.id,version:target.row.value.version}:{id:target.row.value.root.id,version:target.row.value.root.version}):null;
  const choices=new Map<string,AnchorSourcePin>();if(rootPin){const pin={collection:'anchors' as const,...rootPin};choices.set(anchorSourceKey(pin),pin);}if(style){const pin={collection:'anchors' as const,id:style.root.id,version:style.root.version};choices.set(anchorSourceKey(pin),pin);}
  async function freeze(){
    if(!target||!profile){setError('先明确选择正式目标和一份安装配置。');return;}
    const ticket=begin();if(!ticket)return;
    try{
      const chosen=profile.entry,seedValues=castingSeeds(seeds),dimensions=chosen.capabilities.resolutions.value?.find(value=>`${value.width}x${value.height}`===size);
      if(!dimensions||chosen.capabilities.resolutions.verification==='unverified'||chosen.capabilities.aspectRatios.verification==='unverified'||!chosen.capabilities.aspectRatios.value?.includes(ratio(dimensions.width,dimensions.height)))throw new ApiError('INVALID_REQUEST');
      if(target.row.collection==='anchors'&&target.row.value.kind==='voice'||target.row.collection==='anchor_views'&&!chosen.supportsView||style&&!chosen.supportsStyleText||notes.trim()&&!chosen.supportsNotes||chosen.styleImage==='required'&&!style)throw new ApiError('SOURCE_POLICY_MISSING');
      if(appearanceMode&&(!appearance||target.row.collection!=='anchor_views'||!chosen.supportsView||chosen.rootImage!=='required'))throw new ApiError('INVALID_REQUEST');
      const selections=[...choices].filter(([key])=>retained.includes(key)).map(([,pin])=>({pin,reason:reason.trim()}));
      if(style?.fromHistory&&!retained.includes(anchorSourceKey({collection:'anchors',id:style.root.id,version:style.root.version})))throw new ApiError('INVALID_REQUEST');
      const maximumMicros=castingBudgetMicros(budget);
      const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!current(ticket)||ticket.revision!==revision.current)return;
      if(!sameAnchorHead(head,target.head)||style&&!sameAnchorHead(head,style.head)||appearanceMode&&appearance&&!sameAnchorHead(head,appearance.head))throw new ApiError('CONFLICT');if(!head.canWrite||!head.actorId)throw new ApiError('FORBIDDEN');
      const catalog=await client.readAnchorCastingCatalog(scope.projectId,scope.tenantId,scope.userId,ticket.controller.signal);if(!current(ticket)||ticket.revision!==revision.current)return;
      const actual=catalog.profiles.find(entry=>entry.id===chosen.id);
      if(!catalog.preparationsEnabled||!actual||catalog.nativeProjectId!==head.projectId||catalog.authorId!==head.actorId||actual.configurationDigest!==chosen.configurationDigest||actual.workflowDigest!==chosen.workflowDigest||JSON.stringify(actual.mode)!==JSON.stringify(chosen.mode))throw new ApiError('CONFLICT');
      const entry=captureCastingPending({schema:'camery.anchor-casting-pending/local-v1',scope,baseline:{nativeTenantId:catalog.nativeTenantId,nativeProjectId:head.projectId,authorId:head.actorId,snapshotRevision:head.snapshotRevision,writeVersion:head.writeVersion},selection:{deploymentDigest:catalog.deploymentDigest,catalogDigest:catalog.digest,configurationDigest:chosen.configurationDigest,workflowDigest:chosen.workflowDigest},command:{preparationId:newAnchorId(),expectedProjectId:head.projectId,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,profileId:chosen.id,expectedProfileDigest:chosen.configurationDigest,target:{kind:target.row.collection==='anchors'?'root':'view',id:target.row.value.id,version:target.row.value.version},...(appearanceMode&&appearance?{appearance:{id:appearance.value.id,version:appearance.value.version}}:{}),mode:chosen.mode,candidateIds:seedValues.map(()=>newAnchorId()),seeds:seedValues,resolution:dimensions,aspectRatio:ratio(dimensions.width,dimensions.height),useRootImage:chosen.rootImage==='required',style:style?{root:{id:style.root.id,version:style.root.version},useImage:chosen.styleImage==='required'}:null,notes,...(selections.length?{retainedSources:selections}:{}),budgetCap:{currency,maximumMicros}}});
      if(current(ticket)&&ticket.revision===revision.current)onFreeze(entry);
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  const disabled=!active||blocked||busy,entry=profile?.entry;
  return <div className="anchor-casting-editor"><AnchorCastingCatalogPane client={client} tenantId={scope.tenantId} userId={scope.userId} projectId={scope.projectId} active={active} blocked={blocked||busy} onSelect={(catalog,entry)=>edit(()=>{setProfile({catalog,entry});setSize('');})}/>
    <section><h3>选择正式试镜目标</h3><div className="anchor-native-actions"><label>读取集合<select value={collection} disabled={disabled} onChange={event=>edit(()=>setCollection(event.target.value==='anchor_views'?'anchor_views':'anchors'))}><option value="anchors">根锚点</option><option value="anchor_views">派生视图</option></select></label><button type="button" disabled={disabled} onClick={()=>{void load(collection);}}>读取第一页</button></div>
      {page&&<><p>{page.value.collection==='anchors'?'根锚点':'派生视图'} · 总数 {page.value.total} · 第 {page.index+1} 页 · 快照 {page.value.head.snapshotRevision} / 写版本 {page.value.head.writeVersion}</p><ul className="anchor-native-directory">{page.value.rows.map(row=>(row.collection==='anchors'||row.collection==='anchor_views')&&<li key={row.value.id}><span>{row.value.label} · v{row.value.version}</span><button type="button" disabled={disabled} onClick={()=>edit(()=>{setInspect({head:page.value.head,row});setHistory(null);})}>查看此来源</button></li>)}</ul><nav><button type="button" disabled={disabled||page.index===0} onClick={()=>{const i=page.index-1;void load(page.value.collection as 'anchors'|'anchor_views',page.cursors[i],page.cursors.slice(0,i+1),i);}}>上一页</button><button type="button" disabled={disabled||!page.value.nextCursor} onClick={()=>{if(page.value.nextCursor)void load(page.value.collection as 'anchors'|'anchor_views',page.value.nextCursor,[...page.cursors,page.value.nextCursor],page.index+1);}}>下一页</button></nav></>}
      {inspect&&<aside><p>{inspect.row.value.label} <code>{inspect.row.value.id} / v{inspect.row.value.version}</code></p><p>{inspect.row.collection==='anchors'?inspect.row.value.description:inspect.row.value.view}</p><button type="button" disabled={disabled||inspect.row.collection==='anchors'&&inspect.row.value.kind==='voice'} onClick={()=>edit(()=>setTarget(inspect),true)}>将此当前版本设为试镜目标</button>{inspect.row.collection==='anchors'&&inspect.row.value.kind==='style'&&<><button type="button" disabled={disabled} onClick={()=>edit(()=>{if(inspect.row.collection==='anchors')setStyle({head:inspect.head,root:inspect.row.value,fromHistory:false});},true)}>使用此画风版本</button><button type="button" disabled={disabled} onClick={()=>{void loadHistory();}}>读取它的实际历史版本</button></>}</aside>}
      {history&&<section><h4>画风对象历史 · 第 {history.index+1} 页</h4>{history.value.items.map(item=>item.row?.collection==='anchors'&&item.row.value.kind==='style'&&<div key={item.ref.version}><p>{item.row.value.label} · v{item.ref.version} · 声明快照 {item.snapshotRevision}</p><button type="button" disabled={disabled} onClick={()=>edit(()=>{if(item.row?.collection==='anchors')setStyle({head:history.value.head,root:item.row.value,fromHistory:true});},true)}>选为画风来源，保留须另行确认</button></div>)}<button type="button" disabled={disabled||history.index===0} onClick={()=>{const i=history.index-1;void loadHistory(history.cursors[i],history.cursors.slice(0,i+1),history.before.slice(0,i+1),i);}}>较新历史</button><button type="button" disabled={disabled||!history.value.nextCursor} onClick={()=>{if(history.value.nextCursor)void loadHistory(history.value.nextCursor,[...history.cursors,history.value.nextCursor],[...history.before,history.value.items.at(-1)?.ref.version],history.index+1);}}>较旧历史</button></section>}
    </section>
    <fieldset disabled={disabled}><legend>本次准备内容</legend><p>目标：{target?`${target.row.value.label} / v${target.row.value.version}`:'尚未选择'}；模式：{entry?`${entry.label} / ${entry.mode.version}`:'尚未选择'}。</p>{target?.row.collection==='anchor_views'&&<p>派生视图需要当前根版本和完整根图锁；保存时由宿主读取实际原生记录。</p>}
      <p>画风：{style?`${style.root.label} / v${style.root.version}${style.fromHistory?'（实际历史来源）':''}`:'未使用'} {style&&<button type="button" onClick={()=>edit(()=>setStyle(null),true)}>明确移除画风</button>}</p>
      <label><input type="checkbox" checked={appearanceMode} onChange={event=>{const checked=event.currentTarget.checked;edit(()=>{setAppearanceMode(checked);setAppearance(null);});}}/>为已采用的正式造型准备集段图像变体</label>
      {appearanceMode&&<><p>请明确选择一个角色派生视图及根参考图配置；角色根图须先锁定。</p><CastingAppearancePicker client={client} scope={scope} active={active} blocked={blocked||busy} onSelect={value=>edit(()=>setAppearance(value))}/><p>正式造型：{appearance?`${appearance.value.label} / v${appearance.value.version} · ${appearance.value.scene_ids.length} 场`:'尚未选择'}。</p></>}
      <label>已声明尺寸<select value={size} onChange={event=>edit(()=>setSize(event.target.value))}><option value="">明确选择一项尺寸</option>{entry?.capabilities.resolutions.value?.map((value,index)=><option key={`${index}:${value.width}x${value.height}`} value={`${value.width}x${value.height}`}>{value.width} × {value.height} · {ratio(value.width,value.height)}</option>)}</select></label>
      <label>每个候选的固定种子（1–8 个，空格或换行分隔）<textarea value={seeds} maxLength={128} placeholder={'1\n2\n3\n4'} onChange={event=>edit(()=>setSeeds(event.target.value))}/></label><label>备注<textarea value={notes} maxLength={4000} onChange={event=>edit(()=>setNotes(event.target.value))}/></label>
      <div className="anchor-native-actions"><label>预算币种<input value={currency} maxLength={3} placeholder="币种代码" onChange={event=>edit(()=>setCurrency(event.target.value.toUpperCase()))}/></label><label>本轮预算上限（最多 6 位小数）<input value={budget} maxLength={127} inputMode="decimal" onChange={event=>edit(()=>setBudget(event.target.value))}/></label></div>
      <p>{entry?.costPerCandidate.status==='estimated'&&entry.costPerCandidate.unitMicros!==null&&entry.costPerCandidate.currency?`单候选声明估算：${formatCastingAmount(entry.costPerCandidate.unitMicros,entry.costPerCandidate.currency)}`:'单候选费用未知，准备单会保留未知状态。'} 保存准备单不预占或扣费。</p>
      {choices.size>0&&<fieldset><legend>明确保留固定来源</legend><p>根版本包括其固定素材依赖；历史画风须勾选确切版本并说明理由。变更所选来源会清除旧勾选。</p>{[...choices].map(([key,pin])=><label key={key}><input type="checkbox" checked={retained.includes(key)} onChange={event=>{const checked=event.currentTarget.checked;edit(()=>setRetained(values=>checked?[...values,key]:values.filter(value=>value!==key)));}}/>保留 <code>{pin.id} / v{pin.version}</code> 及其固定素材来源</label>)}<label>本批保留理由<textarea value={reason} maxLength={500} onChange={event=>edit(()=>setReason(event.target.value))}/></label></fieldset>}
      <button type="button" disabled={!target||!entry||appearanceMode&&!appearance} onClick={()=>{void freeze();}}>冻结原命令，先核对再保存</button>
    </fieldset>{busy&&<p role="status">正在读取实际来源或冻结原命令…</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}
  </div>;
}
