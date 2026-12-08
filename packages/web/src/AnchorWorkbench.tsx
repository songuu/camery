import {useEffect,useRef,useState} from 'react';
import {ANCHOR_LIBRARY_BYTES,AnchorKindSchema,type AnchorScope,type AnchorKind,type MaterialPin,type AnchorNodePin} from '@camery/ir/anchors';
import {AnchorLibraryGraph,createAnchorLibrary,type AnchorHeadPreview,type AnchorImpact} from '@camery/ir/anchor-graph';
import {anchorLibraryBlob,anchorLibraryMessage,newAnchorId,readAnchorLibrary} from './anchor-library-file.js';
import './anchor-workbench-styles.css';
import type {AnchorLocalRoot} from './anchor-native-pending.js';

const kindNames:Record<AnchorKind,string>={character:'角色',set:'场景',prop:'道具',style:'画风',voice:'声音',host:'主持人'};
const nodeNames={anchor:'根锚点',derived_view:'派生视图',keyframe:'关键帧',shot:'镜头'};
const pinText=(pin:AnchorNodePin)=>`${nodeNames[pin.kind]} ${pin.id} / v${pin.version}`;
const pinKey=(pin:AnchorNodePin)=>JSON.stringify([pin.kind,pin.id,pin.version]);
function save(graph:AnchorLibraryGraph){
  const url=URL.createObjectURL(anchorLibraryBlob(graph));
  try{const link=document.createElement('a');link.href=url;link.download='camery-anchor-library.local.json';link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
function ImpactRows({rows}:{rows:AnchorImpact[]}){
  const [page,setPage]=useState(0),pages=Math.max(1,Math.ceil(rows.length/20)),current=Math.min(page,pages-1);
  return <><p>{rows.length} 个版本节点；每页 20 项。</p>{rows.slice(current*20,current*20+20).map(row=><details key={pinKey(row.node.pin)}><summary>{row.node.label} · {nodeNames[row.node.pin.kind]} v{row.node.pin.version} · {row.change==='became_stale'?'将需要更新':row.change==='restored'?'引用将恢复一致':'待更新原因变化'}</summary><code>{pinText(row.node.pin)}</code><p>切换前的不一致引用：{row.before.length}</p><ul>{row.before.map(pin=><li key={pinKey(pin)}><code>{pinText(pin)}</code></li>)}</ul><p>切换后的不一致引用：{row.after.length}</p><ul>{row.after.map(pin=><li key={pinKey(pin)}><code>{pinText(pin)}</code></li>)}</ul></details>)}{pages>1&&<nav aria-label="影响结果分页"><button type="button" disabled={current===0} onClick={()=>setPage(current-1)}>上一页</button><span>{current+1} / {pages}</span><button type="button" disabled={current===pages-1} onClick={()=>setPage(current+1)}>下一页</button></nav>}</>;
}
function ConsumerList({graph}:{graph:AnchorLibraryGraph}){
  const rows=[...graph.library.derivedViews.map(row=>({kind:'derived_view' as const,...row})),...graph.library.keyframes.map(row=>({kind:'keyframe' as const,...row})),...graph.library.shots.map(row=>({kind:'shot' as const,...row}))];
  const [page,setPage]=useState(0),pages=Math.max(1,Math.ceil(rows.length/20)),current=Math.min(page,pages-1);
  return <section className="anchor-consumers"><h3>派生与取用目录</h3><p>{rows.length} 个对象。以下状态针对各对象的本地头版本；已有文件引用不会自动改写。</p>{rows.slice(current*20,current*20+20).map(row=>{
    const pin={kind:row.kind,id:row.id,version:row.currentVersion},node=graph.node(pin),stale=graph.staleDependencies(pin);
    return <details key={row.id}><summary>{row.label} · {nodeNames[row.kind]} v{row.currentVersion} · {stale.length?'需要更新':'引用一致'}</summary><code>{pinText(pin)}</code>{row.kind==='derived_view'&&<p>视图说明：{row.versions.find(value=>value.version===row.currentVersion)?.view}</p>}<p>直接引用：</p><ul>{node.dependencies.map(ref=><li key={pinKey(ref)}><code>{pinText(ref)}</code></li>)}</ul><p>不一致引用（包括间接依赖）：{stale.length}</p><ul>{stale.map(ref=><li key={pinKey(ref)}><code>{pinText(ref)}</code></li>)}</ul><p>引用一致仅描述版本关系，不代表媒体已生成、载入或通过验收。</p></details>;
  })}{!rows.length&&<p>尚无派生视图、关键帧或镜头取用。</p>}{pages>1&&<nav aria-label="取用目录分页"><button type="button" disabled={current===0} onClick={()=>setPage(current-1)}>上一页</button><span>{current+1} / {pages}</span><button type="button" disabled={current===pages-1} onClick={()=>setPage(current+1)}>下一页</button></nav>}</section>;
}

export function AnchorWorkbench({active,scope,onFormalRoot}:{active:boolean;scope:AnchorScope|null;onFormalRoot?:(value:AnchorLocalRoot)=>void}){
  const [graph,setGraph]=useState<AnchorLibraryGraph|null>(null),[dirty,setDirty]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [offered,setOffered]=useState<{graph:AnchorLibraryGraph;name:string;revision:number}|null>(null),[discard,setDiscard]=useState(false);
  const [tenant,setTenant]=useState(''),[project,setProject]=useState('');
  const [kind,setKind]=useState<AnchorKind>('character'),[label,setLabel]=useState(''),[description,setDescription]=useState('');
  const [selectedId,setSelectedId]=useState(''),[selectedVersion,setSelectedVersion]=useState(0),[versionText,setVersionText]=useState('');
  const [viewLabel,setViewLabel]=useState(''),[viewText,setViewText]=useState('');
  const [consumerKind,setConsumerKind]=useState<'keyframe'|'shot'>('keyframe'),[consumerLabel,setConsumerLabel]=useState(''),[dependency,setDependency]=useState('');
  const [preview,setPreview]=useState<AnchorHeadPreview|null>(null);
  const revision=useRef(0),operation=useRef(0),reading=useRef(false),binding=useRef({active,scopeKey:''});
  const scopeKey=JSON.stringify(scope);binding.current={active,scopeKey};
  useEffect(()=>{operation.current++;reading.current=false;setBusy(false);setOffered(null);setDiscard(false);},[active,scopeKey]);
  useEffect(()=>()=>{operation.current++;reading.current=false;},[]);
  const mismatch=!!(graph&&scope&&(scope.tenantId!==graph.library.scope.tenantId||scope.projectKey!==graph.library.scope.projectKey));
  const canEdit=active&&!busy&&!mismatch;
  const selected=graph?.library.anchors.find(row=>row.id===selectedId)??null;
  const version=selected?.versions.find(row=>row.version===selectedVersion)??null;
  const usage=graph&&selected&&version?graph.usage({kind:'anchor',id:selected.id,version:version.version}):null;
  const pins:MaterialPin[]=graph?[
    ...graph.library.anchors.flatMap(row=>row.versions.map(value=>({kind:'anchor' as const,id:row.id,version:value.version}))),
    ...graph.library.derivedViews.flatMap(row=>row.versions.map(value=>({kind:'derived_view' as const,id:row.id,version:value.version}))),
    ...(consumerKind==='shot'?graph.library.keyframes.flatMap(row=>row.versions.map(value=>({kind:'keyframe' as const,id:row.id,version:value.version}))):[])
  ]:[];
  function commit(next:AnchorLibraryGraph){revision.current++;setGraph(next);setDirty(true);setOffered(null);setDiscard(false);setPreview(null);setError('');setNotice('已更新本地草案；尚未导出文件或保存至服务端。');}
  function change(work:()=>AnchorLibraryGraph){if(!binding.current.active||reading.current||mismatch)return;try{commit(work());}catch(problem){setError(anchorLibraryMessage(problem));}}
  function stop(){operation.current++;reading.current=false;setBusy(false);setOffered(null);setDiscard(false);}
  async function open(file:File){
    if(!binding.current.active||reading.current)return;
    const ticket=++operation.current,startRevision=revision.current,startScope=scopeKey;reading.current=true;setBusy(true);setOffered(null);setDiscard(false);setError('');setNotice('');
    const current=()=>ticket===operation.current&&startRevision===revision.current&&binding.current.active&&binding.current.scopeKey===startScope;
    try{
      if(file.size>ANCHOR_LIBRARY_BYTES)throw new Error('oversize');
      const next=readAnchorLibrary(new Uint8Array(await file.arrayBuffer()));
      if(current())setOffered({graph:next,name:file.name,revision:startRevision});
    }catch(problem){if(current())setError(file.size>ANCHOR_LIBRARY_BYTES?'完整锚点草案最多 8 MiB，未读取截断内容。':anchorLibraryMessage(problem));}
    finally{if(ticket===operation.current){reading.current=false;setBusy(false);}}
  }
  function applyFile(){
    if(!binding.current.active||reading.current||!offered||offered.revision!==revision.current||dirty&&!discard)return;
    revision.current++;setGraph(offered.graph);setDirty(false);setSelectedId('');setSelectedVersion(0);setPreview(null);setOffered(null);setDiscard(false);setDependency('');setError('');setNotice('已载入本地文件；文件中的归属信息不授予服务端权限。');
  }
  function choose(id:string){setSelectedId(id);setSelectedVersion(graph?.library.anchors.find(row=>row.id===id)?.currentVersion??0);setPreview(null);setVersionText('');setViewLabel('');setViewText('');}
  function exportFile(){if(!binding.current.active||reading.current||!graph)return;try{save(graph);setNotice('已发起本地 JSON 下载；请确认文件实际保存完成。');setError('');}catch(problem){setError(anchorLibraryMessage(problem));}}
  return <section className="anchor-workbench" aria-label="锚点工作台"><header className="anchor-title"><div><span className="anchor-kicker">PHASE 02 / ANCHOR LIBRARY</span><h2>把形象固定在版本上</h2><p>根锚点、派生视图与镜头取用，在同一张引用图里留痕。</p></div><span className="anchor-local-tag">本地草案 · 未接入生成</span></header>
    <div className="anchor-filebar"><label>读取锚点草案<input type="file" accept=".json,application/json" disabled={!active||busy} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label><button type="button" disabled={!active||busy||!graph} onClick={exportFile}>导出完整本地 JSON</button>{busy&&<button type="button" onClick={stop}>停止本次读取</button>}</div>
    <p className="anchor-note">完整 UTF-8 JSON，最多 8 MiB。编辑仅保留在当前页面内存；离开项目、重连或关闭页面前请导出。{dirty?' 当前草案有本地修改。':''}</p>
    {error&&<p role="alert" className="anchor-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {offered&&<section className="anchor-offer"><h3>待载入：{offered.name}</h3><p>归属 {offered.graph.library.scope.tenantId} / {offered.graph.library.scope.projectKey}；{offered.graph.library.anchors.length} 个根锚点、{offered.graph.library.derivedViews.length} 个派生视图、{offered.graph.library.keyframes.length} 个关键帧、{offered.graph.library.shots.length} 个镜头。</p>{scope&&(offered.graph.library.scope.tenantId!==scope.tenantId||offered.graph.library.scope.projectKey!==scope.projectKey)&&<p>此文件与当前项目归属不同；载入后仅供阅读与导出。</p>}{dirty&&<label><input type="checkbox" checked={discard} onChange={event=>setDiscard(event.target.checked)}/>明确丢弃当前页面尚未另存的修改，以此文件替换</label>}<button type="button" disabled={!active||busy||dirty&&!discard} onClick={applyFile}>载入这份本地草案</button><button type="button" onClick={()=>{setOffered(null);setDiscard(false);}}>保留当前草案</button></section>}
    {!graph?<section className="anchor-empty"><h3>从第一份根锚点开始</h3><p>没有预置示例或生成素材。可读取已有草案，或建立一份独立的本地资料库。</p>{!scope&&<><label>本地归属标识<input value={tenant} maxLength={128} onChange={event=>setTenant(event.target.value)} placeholder="studio-local"/></label><label>本地项目标识<input value={project} maxLength={128} onChange={event=>setProject(event.target.value)} placeholder="my-project"/></label><p>使用字母、数字、点、下划线、冒号或连字符，以字母或数字开头。这些本地标识不创建账号或服务端项目。</p></>}<button type="button" disabled={!active||busy||!scope&&(!tenant||!project)} onClick={()=>change(()=>createAnchorLibrary(scope??{tenantId:tenant,projectKey:project}))}>新建本地锚点库</button></section>:<>
      <div className="anchor-scope"><code>{graph.library.scope.tenantId} / {graph.library.scope.projectKey}</code><span>{graph.library.anchors.length} 根锚点 · {graph.library.derivedViews.length} 派生视图</span></div>{mismatch&&<p role="status" className="anchor-warning">归属与当前项目不同。当前只读；原服务端项目不会被改变。</p>}
      <div className="anchor-layout"><aside><h3>根锚点目录</h3><label>选择根锚点<select value={selectedId} onChange={event=>choose(event.target.value)}><option value="">请选择</option>{graph.library.anchors.map(row=><option key={row.id} value={row.id}>{kindNames[row.kind]} / {row.label} / 头 v{row.currentVersion}</option>)}</select></label>
        <fieldset disabled={!canEdit}><legend>新增根锚点</legend><label>类型<select value={kind} onChange={event=>{const next=AnchorKindSchema.safeParse(event.target.value);if(next.success)setKind(next.data);}}>{AnchorKindSchema.options.map(value=><option key={value} value={value}>{kindNames[value]}</option>)}</select></label><label>名称<input value={label} maxLength={256} onChange={event=>setLabel(event.target.value)}/></label><label>形象 / 声音说明<textarea value={description} maxLength={16_384} onChange={event=>setDescription(event.target.value)}/></label><button type="button" disabled={!label.trim()||!description.trim()} onClick={()=>change(()=>graph.addAnchor(newAnchorId(),kind,label,description))}>建立 v1 · 尚无媒体</button></fieldset></aside>
        <div className="anchor-detail">{selected&&version?<><header><h3>{selected.label}</h3><code>{selected.id}</code><p>{kindNames[selected.kind]} · 当前本地头版本 v{selected.currentVersion}</p><label>阅读确切版本<select value={version.version} onChange={event=>{setSelectedVersion(Number(event.target.value));setPreview(null);}}>{selected.versions.map(row=><option key={row.version} value={row.version}>v{row.version}{row.version===selected.currentVersion?' · 当前头版本':''}</option>)}</select></label></header><p className="anchor-description">{version.description}</p>{onFormalRoot&&<button type="button" disabled={!canEdit} onClick={()=>onFormalRoot({id:selected.id,version:version.version,kind:selected.kind,label:selected.label,description:version.description,asset:version.asset})}>带入正式根候选，保留本地版本</button>}{version.asset?<details><summary>媒体引用元数据 · 未载入媒体</summary><pre>{JSON.stringify(version.asset,null,2)}</pre></details>:<p>此版本尚无媒体引用。文字版本不代表已完成试镜或生成。</p>}
          {usage&&<div className="anchor-counts"><div><strong>{usage.currentDirect.length}</strong><span>当前头版本直接使用</span></div><div><strong>{usage.currentTransitive.length}</strong><span>当前头版本全部使用</span></div><div><strong>{usage.transitive.length}</strong><span>含历史的全部版本节点</span></div></div>}
          <fieldset disabled={!canEdit}><legend>追加文字版本</legend><label>新版本说明<textarea value={versionText} maxLength={16_384} onChange={event=>setVersionText(event.target.value)}/></label><p>从本地头版本 v{selected.currentVersion} 追加，保留旧记录；不会复制媒体，也不会自动切换头版本。</p><button type="button" disabled={!versionText.trim()} onClick={()=>change(()=>graph.appendAnchorVersion(selected.id,selected.currentVersion,versionText))}>追加候选版本</button></fieldset>
          <fieldset disabled={!canEdit}><legend>从根锚点 v{version.version} 派生视图</legend><label>视图名称<input value={viewLabel} maxLength={256} onChange={event=>setViewLabel(event.target.value)}/></label><label>方向 / 景别 / 情绪<input value={viewText} maxLength={256} onChange={event=>setViewText(event.target.value)} placeholder="例如：侧面全身，保持中性光线"/></label><button type="button" disabled={!viewLabel.trim()||!viewText.trim()} onClick={()=>change(()=>graph.addDerivedView(newAnchorId(),viewLabel,{id:selected.id,version:version.version},viewText))}>登记根版本派生计划</button><p>只登记根版本引用；不提交生成任务或继承上一个派生视图。</p></fieldset>
          <section className="anchor-switch"><h4>切换本地头版本</h4><p>将 v{selected.currentVersion} 切换为正在阅读的 v{version.version}。原引用、旧媒体和历史版本全部保留。</p><button type="button" disabled={!canEdit||version.version===selected.currentVersion} onClick={()=>{try{setPreview(graph.previewHeadSwitch(selected.id,selected.currentVersion,version.version));setError('');}catch(problem){setError(anchorLibraryMessage(problem));}}}>预览确切影响</button>
            {preview&&preview.anchorId===selected.id&&preview.to===version.version&&<><h4>v{preview.from} → v{preview.to} · 待应用</h4><ImpactRows key={`${revision.current}:${selected.id}:${preview.from}:${preview.to}:current`} rows={preview.impacts.filter(row=>row.node.isCurrentHead)}/><details><summary>查看历史版本的状态变化</summary><ImpactRows key={`${revision.current}:${selected.id}:${preview.from}:${preview.to}:history`} rows={preview.impacts.filter(row=>!row.node.isCurrentHead)}/></details><p>仅改变本地头版本；不改写任何取用引用，不自动重新生成。费用尚未估计。</p><button type="button" disabled={!canEdit} onClick={()=>change(()=>graph.switchHead(preview.anchorId,preview.from,preview.to))}>应用这次本地头版本切换</button></>}
          </section></>:<p className="anchor-empty-selection">选择一个根锚点，阅读版本、登记派生并预览影响。</p>}</div></div>
      <fieldset className="anchor-take" disabled={!canEdit}><legend>登记明确版本的取用计划</legend><label>对象类型<select value={consumerKind} onChange={event=>{setConsumerKind(event.target.value==='shot'?'shot':'keyframe');setDependency('');}}><option value="keyframe">关键帧</option><option value="shot">镜头</option></select></label><label>名称<input value={consumerLabel} maxLength={256} onChange={event=>setConsumerLabel(event.target.value)}/></label><label>确切引用<select value={dependency} onChange={event=>setDependency(event.target.value)}><option value="">请选择版本</option>{pins.map(pin=><option key={pinKey(pin)} value={pinKey(pin)}>{graph.node(pin).label} · {nodeNames[pin.kind]} v{pin.version}</option>)}</select></label><button type="button" disabled={!consumerLabel.trim()||!pins.some(pin=>pinKey(pin)===dependency)} onClick={()=>{const pin=pins.find(row=>pinKey(row)===dependency);if(pin)change(()=>graph.addConsumer(consumerKind,newAnchorId(),consumerLabel,'',[pin]));}}>登记本地取用计划</button><p>只建立版本依赖；不会创建正式分镜包或发起模型调用。可在导入文件中描述多个确切取用引用。</p></fieldset>
      <ConsumerList graph={graph}/>
    </>}
  </section>;
}
