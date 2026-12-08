import {useEffect,useRef,useState,type ReactNode} from 'react';
import {snapshotJson} from '@camery/methods/json';
import {ScreenplayDraftSchema,SCREENPLAY_DRAFT_BYTES,type ScreenplayDraft} from '@camery/script/screenplay/contracts';
import './screenplay-draft-editor.css';
import type {ScreenplayReferenceCollection,ScreenplayReferenceRow} from '@camery/ir/screenplay-review';
import {ScreenplayContinuityEditor} from './ScreenplayContinuityEditor.js';
import type {ScreenplayPreviousChoice} from './ScreenplayPreviousLedgerPicker.js';
import {screenplayDraftIdsUnique,screenplayIssueLocation,type ScreenplayIssueFocus} from './screenplay-issue-location.js';
import {ScreenplayTransferPane} from './ScreenplayTransferPane.js';
import {transferScreenplayDraft,type ScreenplayTransferRequest} from './screenplay-draft-transfer.js';
import {ScreenplayDraftSearchPane} from './ScreenplayDraftSearchPane.js';
import {screenplayDraftSearchLocation,type ScreenplaySearchFocus,type ScreenplaySearchRow,type ScreenplaySearchKind} from './screenplay-draft-search.js';
import {screenplayEditorNode} from './screenplay-editor-node.js';
import {screenplayVoiceNames as voiceLabels,screenplayBeatNames as beatLabels} from './screenplay-draft-presentation.js';
import {ScreenplayRemovalPane,screenplayRemovalReasons} from './ScreenplayRemovalPane.js';
import {prepareScreenplayRemoval,type ScreenplayRemovalRequest} from './screenplay-draft-removal.js';
import {ScreenplayOrderPane,screenplayOrderReasons} from './ScreenplayOrderPane.js';
import {prepareScreenplayOrder,type ScreenplayOrderRequest,type ScreenplayOrderLocation} from './screenplay-draft-order.js';

interface Props {value:string;issueFocus?:ScreenplayIssueFocus;disabled:boolean;onChange:(value:string)=>void;renderReferencePicker?:(collection:ScreenplayReferenceCollection,onChoose:(row:ScreenplayReferenceRow)=>void)=>ReactNode;renderCitationEditor?:(targetId:string,citations:ScreenplayDraft['scenes'][number]['beats'][number]['origin']['citations'],onChange:(citations:ScreenplayDraft['scenes'][number]['beats'][number]['origin']['citations'])=>boolean)=>ReactNode;renderPreviousLedger?:(target:ScreenplayDraft['continuity'][number],index:number,onChoose:(choice:ScreenplayPreviousChoice)=>void)=>ReactNode;renderStructureEditor?:(draft:ScreenplayDraft,onChange:(draft:ScreenplayDraft)=>boolean)=>ReactNode}
type Scene=ScreenplayDraft['scenes'][number];
type Beat=Scene['beats'][number];
type Line=Beat['lines'][number];
const PAGE=20;
interface DraftHistory {past:ScreenplayDraft[];future:ScreenplayDraft[]}
const emptyHistory=():DraftHistory=>({past:[],future:[]});
function move<T>(rows:T[],index:number,delta:number):T[]{const target=index+delta;if(target<0||target>=rows.length)return rows;const next=[...rows];[next[index],next[target]]=[next[target]!,next[index]!];return next;}

/** This editor publishes only local JSON. Existing preview and immutable review commands retain authority. */
export function ScreenplayDraftEditor({value,issueFocus,disabled,onChange,renderReferencePicker,renderStructureEditor,renderCitationEditor,renderPreviousLedger}:Props){
  const[draft,setDraft]=useState<ScreenplayDraft|null>(null),[history,setHistory]=useState<DraftHistory>(emptyHistory),[sceneId,setSceneId]=useState(''),[beatId,setBeatId]=useState(''),[page,setPage]=useState(0),[error,setError]=useState('');
  const [located,setLocated]=useState<ScreenplayIssueFocus|null>(null),appliedFocus=useRef<ScreenplayIssueFocus|null>(null),scrolledFocus=useRef<ScreenplayIssueFocus|null>(null),root=useRef<HTMLElement|null>(null),focusOwner=useRef({value,disabled,issueFocus});focusOwner.current={value,disabled,issueFocus};
  const [searchLocated,setSearchLocated]=useState<ScreenplaySearchFocus|null>(null),searchSequence=useRef(0),searchScrolled=useRef<number|null>(null);
  const [ordered,setOrdered]=useState<{draft:ScreenplayDraft;draftText:string;sequence:number;location:ScreenplayOrderLocation}|null>(null),orderSequence=useRef(0),orderScrolled=useRef<number|null>(null);
  const published=useRef<string|null>(null),current=draft&&published.current===value?draft:null;
  const transferOwner=useRef({draft:current,value,disabled,sceneId,beatId,onChange});transferOwner.current={draft:current,value,disabled,sceneId,beatId,onChange};
  const historyOwner=useRef({draft:current,value,disabled,onChange,history});historyOwner.current={draft:current,value,disabled,onChange,history};
  const sceneIndex=current?.scenes.findIndex(row=>row.id===sceneId)??-1,scene=sceneIndex>=0?current!.scenes[sceneIndex]:undefined;
  const beatIndex=scene?.beats.findIndex(row=>row.id===beatId)??-1,beat=beatIndex>=0?scene!.beats[beatIndex]:undefined;
  const lastPage=Math.max(0,Math.ceil((beat?.lines.length??0)/PAGE)-1),linePage=Math.min(page,lastPage);
  const orderTarget=ordered?.draft===current&&ordered.draftText===value?ordered:null;
  const orderOwner=useRef({...transferOwner.current,linePage,focus:orderTarget});orderOwner.current={...transferOwner.current,linePage,focus:orderTarget};
  const searchTarget=searchLocated?.draft===current&&searchLocated.draftText===value?searchLocated:null;
  const searchOwner=useRef({draft:current,value,disabled,onChange,focus:searchTarget});searchOwner.current={draft:current,value,disabled,onChange,focus:searchTarget};
  const focused=!searchTarget&&issueFocus&&located===issueFocus&&issueFocus.draftText===value?issueFocus:null;
  useEffect(()=>{
    if(!issueFocus||issueFocus.location.kind==='json'||appliedFocus.current===issueFocus||disabled||issueFocus.draftText!==value)return;
    appliedFocus.current=issueFocus;setSearchLocated(null);setOrdered(null);
    try{const ready=current??ScreenplayDraftSchema.parse(snapshotJson(JSON.parse(value),SCREENPLAY_DRAFT_BYTES,65536));if(!screenplayDraftIdsUnique(ready))throw new Error('duplicate IDs');const target=screenplayIssueLocation(ready,issueFocus.path);if(!target||JSON.stringify(target)!==JSON.stringify(issueFocus.location))throw new Error('location changed');if(!current){published.current=value;setDraft(ready);setHistory(emptyHistory());}if(target.kind==='scene'||target.kind==='beat'||target.kind==='line'){const scene=ready.scenes.find(row=>row.id===target.sceneId)!;setSceneId(scene.id);setBeatId(target.kind==='scene'?scene.beats[0]!.id:target.beatId);setPage(target.kind==='line'?Math.floor(target.lineIndex/PAGE):0);}setLocated(issueFocus);setError('');}catch{setError('未定位到可靠的当前稿件位置；请核对整稿 JSON 和局部 ID 后重新预览。原稿与历史保留。');}
  },[issueFocus,value,disabled,draft]);
  useEffect(()=>{
    // A replaced JSON draft starts a new editing session; returning to old text must not revive its history.
    if(published.current===null||published.current===value)return;
    published.current=null;setDraft(null);setHistory(emptyHistory());setLocated(null);setSearchLocated(null);setOrdered(null);
  },[value]);
  useEffect(()=>{
    if(!focused||disabled||scrolledFocus.current===focused||focused.location.kind==='continuity'||focused.location.kind==='context'&&focused.location.section==='continuity')return;
    const frame=requestAnimationFrame(()=>{if(focusOwner.current.issueFocus!==focused||focusOwner.current.value!==focused.draftText||focusOwner.current.disabled||searchOwner.current.focus!==null)return;const owner=root.current;if(!owner)return;const node=screenplayEditorNode(owner,focused.location);
      if(node){scrolledFocus.current=focused;node.focus({preventScroll:true});node.scrollIntoView({block:'center',behavior:'auto'});}
    });return()=>cancelAnimationFrame(frame);
  },[focused,disabled,sceneId,beatId,linePage,current]);
  useEffect(()=>{
    if(!searchTarget||disabled||searchScrolled.current===searchTarget.sequence)return;
    const frame=requestAnimationFrame(()=>{
      const actual=searchOwner.current;if(actual.disabled||actual.focus!==searchTarget||actual.draft!==searchTarget.draft||actual.value!==searchTarget.draftText)return;
      const node=root.current?screenplayEditorNode(root.current,searchTarget.location):null;
      if(node){searchScrolled.current=searchTarget.sequence;node.focus({preventScroll:true});node.scrollIntoView({block:'center',behavior:'auto'});}
    });return()=>cancelAnimationFrame(frame);
  },[searchTarget,disabled,sceneId,beatId,linePage,current]);
  useEffect(()=>{if(ordered&&(ordered.draft!==current||ordered.draftText!==value))setOrdered(null);},[ordered,current,value]);
  useEffect(()=>{
    if(!orderTarget||disabled||orderScrolled.current===orderTarget.sequence)return;
    const frame=requestAnimationFrame(()=>{const actual=orderOwner.current;if(actual.disabled||actual.focus!==orderTarget||actual.draft!==orderTarget.draft||actual.value!==orderTarget.draftText)return;const node=root.current?screenplayEditorNode(root.current,orderTarget.location):null;if(node){orderScrolled.current=orderTarget.sequence;node.focus({preventScroll:true});node.scrollIntoView({block:'center',behavior:'auto'});}});return()=>cancelAnimationFrame(frame);
  },[orderTarget,disabled,sceneId,beatId,linePage,current]);
  function locateSearch(row:ScreenplaySearchRow,expected:ScreenplayDraft):void{
    const owner=searchOwner.current;
    if(owner.disabled||!current||owner.draft!==current||current!==expected||owner.value!==published.current||owner.onChange!==onChange)return;
    const location=screenplayDraftSearchLocation(current,row);
    if(!location){setError('搜索条目没有对应当前稿中唯一的原路径与 ID，未定位相近条目。');return;}
    const actualScene=current.scenes.find(scene=>scene.id===location.sceneId);if(!actualScene)return;
    setLocated(null);setOrdered(null);setSearchLocated({sequence:++searchSequence.current,draft:current,draftText:value,row,location});
    setSceneId(location.sceneId);setBeatId(location.kind==='scene'?(actualScene.beats[0]?.id??''):location.beatId);setPage(location.kind==='line'?Math.floor(location.lineIndex/PAGE):0);setError('');
  }
  const searchMark=(kind:ScreenplaySearchKind,id:string)=>searchTarget?.row.kind===kind&&searchTarget.row.id===id?{'data-screenplay-search-current':true,'aria-current':'location' as const}:{};
  const orderMark=(kind:ScreenplaySearchKind,id:string)=>{if(!orderTarget||orderTarget.location.kind!==kind)return {};const location=orderTarget.location,target=location.kind==='scene'?location.sceneId:location.kind==='beat'?location.beatId:location.lineId;return target===id?{'data-screenplay-order-current':true,'aria-current':'location' as const}:{};};
  function open(){
    if(disabled)return;
    try{const next=ScreenplayDraftSchema.parse(snapshotJson(JSON.parse(value),SCREENPLAY_DRAFT_BYTES,65536));if(!screenplayDraftIdsUnique(next)){setError('场景、节拍或台词的 local ID 重复，无法可靠定位。请在完整 JSON 中明确修正后重新载入；不会自动换 ID。');return;}published.current=value;setDraft(next);setHistory(emptyHistory());setLocated(null);setSearchLocated(null);setOrdered(null);setSceneId(next.scenes[0]!.id);setBeatId(next.scenes[0]!.beats[0]!.id);setPage(0);setError('');}catch{setError('当前 JSON 尚不是完整有效的 ScreenplayDraft，或超过 1 MiB。请先修正 JSON，再明确载入；不会用空稿覆盖。');}
  }
  function update(next:ScreenplayDraft,travel?:'undo'|'redo'){
    const owner=historyOwner.current;
    if(disabled||!current||owner.disabled||owner.draft!==current||owner.value!==published.current||owner.onChange!==onChange||owner.history!==history)return false;
    if(travel&&next!==(travel==='undo'?history.past.at(-1):history.future[0]))return false;
    try{
      snapshotJson(next,SCREENPLAY_DRAFT_BYTES,65536);const text=JSON.stringify(next,null,2);onChange(text);published.current=text;setDraft(next);setLocated(null);setSearchLocated(null);setOrdered(null);
      const nextHistory:DraftHistory=travel==='undo'?{past:history.past.slice(0,-1),future:[current,...history.future].slice(0,20)}:travel==='redo'?{past:[...history.past.slice(-19),current],future:history.future.slice(1)}:{past:[...history.past.slice(-19),current],future:[]};
      // Invalidate callbacks from this render immediately, including changes whose JSON text is identical.
      historyOwner.current={...owner,draft:next,value:text,history:nextHistory};setHistory(nextHistory);
      setError('');return true;
    }catch{setError('本次修改未写入草稿：内容超过 1 MiB 或不能完整序列化。原草稿保留。');return false;}
  }
  function restoreHistory(direction:'undo'|'redo'){
    const next=direction==='undo'?history.past.at(-1):history.future[0];
    if(!next||!update(next,direction))return;
    const restoredScene=next.scenes.find(row=>row.id===sceneId)??next.scenes[0],restoredBeat=restoredScene?.beats.find(row=>row.id===beatId)??restoredScene?.beats[0];
    setSceneId(restoredScene?.id??'');setBeatId(restoredBeat?.id??'');setPage(0);
  }
  const updateScene=(next:Scene)=>current&&scene?update({...current,scenes:current.scenes.map((row,index)=>index===sceneIndex?next:row)}):false;
  const updateBeat=(next:Beat)=>scene&&beat?updateScene({...scene,beats:scene.beats.map((row,index)=>index===beatIndex?next:row)}):false;
  const updateLine=(index:number,next:Line)=>{if(beat)updateBeat({...beat,lines:beat.lines.map((row,at)=>at===index?next:row)});};
  function transfer(request:ScreenplayTransferRequest,expected:ScreenplayDraft):boolean{
    const owner=transferOwner.current;
    if(!current||owner.disabled||owner.draft!==current||current!==expected||owner.value!==published.current||owner.onChange!==onChange||request.sceneId!==owner.sceneId||request.beatId!==owner.beatId)return false;
    const result=transferScreenplayDraft(current,request);
    if(result.status==='unavailable'){
      setError({ambiguous_ids:'局部 ID 不唯一，未按相近条目迁移。',missing_source:'原待迁移条目已不在当前稿中。',missing_target:'实际目标或插入位置已变化，请重新选择。',same_container:'请明确选择另一个场景或节拍；原容器内可用上移／下移。',empty_scene:'不能把来源场景迁成空场景，请先明确增加另一拍。',target_full:'目标已达到原数量上限，未迁移或截断条目。'}[result.reason]);return false;
    }
    if(!update(result.draft))return false;
    setSceneId(result.sceneId);setBeatId(result.beatId);setPage(result.lineIndex===null?0:Math.floor(result.lineIndex/PAGE));return true;
  }
  function remove(request:ScreenplayRemovalRequest,expected:ScreenplayDraft):boolean{
    const owner=transferOwner.current;
    if(!current||owner.disabled||owner.draft!==current||current!==expected||owner.value!==published.current||owner.onChange!==onChange||request.sceneId!==owner.sceneId||request.kind!=='scene'&&request.beatId!==owner.beatId)return false;
    const prepared=prepareScreenplayRemoval(current,request);
    if(prepared.status==='unavailable'){setError(screenplayRemovalReasons[prepared.reason]);return false;}
    if(!update(prepared.draft))return false;
    if(request.kind==='scene'){setSceneId('');setBeatId('');setPage(0);}else if(request.kind==='beat'){setBeatId('');setPage(0);}
    return true;
  }
  function reorder(request:ScreenplayOrderRequest,expected:ScreenplayDraft):boolean{
    const owner=orderOwner.current;
    if(!current||owner.disabled||owner.draft!==current||current!==expected||owner.value!==published.current||owner.onChange!==onChange||request.sceneId!==owner.sceneId||request.kind!=='scene'&&request.beatId!==owner.beatId)return false;
    if(request.kind==='line'){const sourceIndex=beat?.lines.findIndex(line=>line.id===request.lineId)??-1;if(sourceIndex<owner.linePage*PAGE||sourceIndex>=(owner.linePage+1)*PAGE)return false;}
    const result=prepareScreenplayOrder(current,request);if(result.status==='unavailable'){setError(screenplayOrderReasons[result.reason]);return false;}
    if(!update(result.draft))return false;
    setSceneId(result.location.sceneId);setBeatId(result.location.kind==='scene'?owner.beatId:result.location.beatId);setPage(result.location.kind==='line'?Math.floor(result.location.lineIndex/PAGE):owner.linePage);
    setLocated(null);setOrdered({draft:result.draft,draftText:published.current!,sequence:++orderSequence.current,location:result.location});return true;
  }
  function fresh(prefix:string){const used=new Set(current?.scenes.flatMap(row=>[row.id,...row.beats.flatMap(item=>[item.id,...item.lines.map(line=>line.id)])]));let id:string;do{id=`${prefix}-${crypto.randomUUID()}`;}while(used.has(id));return id;}
  const newBeat=():Beat=>({id:fresh('beat'),kind:'action',summary:'',outlineBeatIds:[],origin:{kind:'invented',reason:'',citations:[]},plannedPause:{minMs:0,maxMs:0},lines:[]});
  function addScene(){if(!current||disabled||current.scenes.length>=128)return;const first=newBeat(),next:Scene={id:fresh('scene'),title:'',locationId:null,characterIds:[],startState:'',endState:'',beats:[first]};if(update({...current,scenes:[...current.scenes,next]})){setSceneId(next.id);setBeatId(first.id);setPage(0);}}
  function addBeat(){if(!scene||disabled||scene.beats.length>=2048)return;const next=newBeat();if(updateScene({...scene,beats:[...scene.beats,next]})){setBeatId(next.id);setPage(0);}}
  function addLine(){if(!current||!beat||disabled||current.scenes.reduce((sum,row)=>sum+row.beats.reduce((count,item)=>count+item.lines.length,0),0)>=8192)return;if(updateBeat({...beat,lines:[...beat.lines,{id:fresh('line'),speakerId:'',kind:'on_screen',text:'',delivery:''}]}))setPage(Math.floor(beat.lines.length/PAGE));}
  const field=(label:string,text:string,maxLength:number,onText:(text:string)=>void,rows=3)=><label className="screenplay-draft-field" data-screenplay-field={label}>{label}<textarea rows={rows} maxLength={maxLength} value={text} disabled={disabled} onChange={event=>onText(event.target.value)}/></label>;
  return <section ref={root} className="screenplay-draft-editor" aria-label="节拍剧本结构化编辑"><header><p>SCREENPLAY / BEAT EDITOR</p><h3>按场景、节拍和声音编辑。</h3><p>只修改同一份内存草稿。新增行的说话人需明确填写；空字段可暂存于编辑中，正式预览仍沿原完整规则。</p></header>
    {orderTarget&&<aside className="screenplay-order-located" role="status"><strong>本地顺序已调整：{orderTarget.location.label}</strong><p>原对象与引用保留，尚未保存人审或采用；需按新顺序明确重新预览。</p><button type="button" disabled={disabled} onClick={()=>setOrdered(null)}>清除本次移动定位标记</button></aside>}
    {searchTarget&&<aside className="screenplay-search-located" role="status"><strong>当前稿搜索定位：{searchTarget.row.label}</strong><p>原 ID <code>{searchTarget.row.id}</code> · 原路径 <code>{searchTarget.row.path}</code>。这里只定位编辑位置，没有创建规则问题或改变审阅理由。</p><button type="button" disabled={disabled} onClick={()=>setSearchLocated(null)}>清除搜索定位标记</button></aside>}
    {focused&&<aside className="screenplay-draft-located" role="status"><strong>问题定位：{focused.location.label}</strong><p>原问题路径 <code>{focused.path}</code>。定位不修改草稿；修改后需明确重新预览。</p></aside>}
    {error&&<p className="screenplay-draft-warning" role="alert">{error}</p>}
    {!current?<><p>载入当前整稿后开始编辑。JSON 在其他位置改变时，需再次明确载入，避免旧编辑覆盖新内容。</p><button type="button" disabled={disabled||!value} onClick={open}>载入当前 JSON 到节拍编辑器</button></>:<>
      <ScreenplayDraftSearchPane draft={current} disabled={disabled} onLocate={locateSearch}/>
      <div className="screenplay-draft-toolbar" aria-label="整稿本地撤回与重做"><button type="button" disabled={disabled||!history.past.length} onClick={()=>restoreHistory('undo')}>撤回上一步草稿修改</button><button type="button" disabled={disabled||!history.future.length} onClick={()=>restoreHistory('redo')}>重做上一步草稿修改</button><span role="status">可撤回 {history.past.length} 步 · 可重做 {history.future.length} 步 · 最近 20 步整稿</span><button type="button" disabled={disabled||current.scenes.length>=128} onClick={addScene}>增加场景</button></div>
      <p>撤回与重做一起恢复正文、声音、引用、钩子、模块及四账声明。继续修改会清除旧重做分支；切换或重新载入 JSON 后历史重新开始，理由和已存审阅单独保留。</p>
      <p>修改尚未保存；移动／删除不自动修正钩子、模块、大纲或连续性引用。</p>
      {field('剧本标题',current.title,120,text=>update({...current,title:text}),2)}
      <label className="screenplay-draft-field">场景<select value={scene?.id??''} disabled={disabled} onChange={event=>{const selected=current.scenes.find(row=>row.id===event.target.value);setSceneId(event.target.value);setBeatId(selected?.beats[0]?.id??'');setPage(0);}}><option value="">请选择场景</option>{current.scenes.map((row,index)=><option key={row.id} value={row.id}>{index+1}. {row.title||'（标题待填）'} · {row.id}</option>)}</select></label>
      {scene&&<><div tabIndex={-1} data-screenplay-scene={scene.id} {...searchMark('scene',scene.id)} {...orderMark('scene',scene.id)} className={`screenplay-draft-toolbar${focused?.location.kind==='scene'&&focused.location.sceneId===scene.id?' screenplay-draft-target':''}`}><code>{scene.id}</code><button type="button" disabled={disabled||sceneIndex===0} onClick={()=>update({...current,scenes:move(current.scenes,sceneIndex,-1)})}>场景上移</button><button type="button" disabled={disabled||sceneIndex+1===current.scenes.length} onClick={()=>update({...current,scenes:move(current.scenes,sceneIndex,1)})}>场景下移</button><ScreenplayOrderPane draft={current} source={{kind:'scene',sceneId:scene.id}} disabled={disabled} onMove={reorder}/><ScreenplayRemovalPane draft={current} request={{kind:'scene',sceneId:scene.id}} disabled={disabled} onRemove={remove}/></div>
        {field('场景标题',scene.title,120,text=>updateScene({...scene,title:text}),2)}{field('开场状态',scene.startState,4000,text=>updateScene({...scene,startState:text}))}{field('结束状态',scene.endState,4000,text=>updateScene({...scene,endState:text}))}
        <p>场地：{scene.locationId??'null · 未指定'}。原生引用不由姓名推断；选择目录只写入原 ID，不改变准备上下文中的原版本。</p>{renderReferencePicker?.('locations',row=>updateScene({...scene,locationId:row.id}))}<button type="button" disabled={disabled||scene.locationId===null} onClick={()=>updateScene({...scene,locationId:null})}>明确将场地设为 null</button>
        <p>本场景参与角色：{scene.characterIds.length===0?'未填写':''}</p><div className="screenplay-draft-toolbar">{scene.characterIds.map((id,index)=><span key={`${index}:${id}`}><code>{id}</code><button type="button" disabled={disabled} onClick={()=>updateScene({...scene,characterIds:scene.characterIds.filter((_,at)=>at!==index)})}>移除此参与角色</button></span>)}</div><p>移除参与角色不会删除其台词或改派说话人，需明确重新预览。</p>{renderReferencePicker?.('characters',row=>{if(scene.characterIds.includes(row.id)){setError('该原角色已在本场景参与列表中。');return;}if(scene.characterIds.length>=16384){setError('参与角色数已达到原契约上限。');return;}updateScene({...scene,characterIds:[...scene.characterIds,row.id]});})}
        <div className="screenplay-draft-toolbar"><label>节拍<select value={beat?.id??''} disabled={disabled} onChange={event=>{setBeatId(event.target.value);setPage(0);}}><option value="">请选择节拍</option>{scene.beats.map((row,index)=><option key={row.id} value={row.id}>{index+1}. {beatLabels[row.kind]} · {row.id}</option>)}</select></label><button type="button" disabled={disabled||scene.beats.length>=2048} onClick={addBeat}>增加节拍</button></div>
        {beat&&<><div tabIndex={-1} data-screenplay-beat={beat.id} {...searchMark('beat',beat.id)} {...orderMark('beat',beat.id)} className={`screenplay-draft-toolbar${focused?.location.kind==='beat'&&focused.location.beatId===beat.id?' screenplay-draft-target':''}`}><code>{beat.id}</code><button type="button" disabled={disabled||beatIndex===0} onClick={()=>updateScene({...scene,beats:move(scene.beats,beatIndex,-1)})}>节拍上移</button><button type="button" disabled={disabled||beatIndex+1===scene.beats.length} onClick={()=>updateScene({...scene,beats:move(scene.beats,beatIndex,1)})}>节拍下移</button><ScreenplayOrderPane draft={current} source={{kind:'beat',sceneId:scene.id,beatId:beat.id}} disabled={disabled} onMove={reorder}/><ScreenplayRemovalPane draft={current} request={{kind:'beat',sceneId:scene.id,beatId:beat.id}} disabled={disabled} onRemove={remove}/></div>
          <label className="screenplay-draft-field">节拍类别<select value={beat.kind} disabled={disabled} onChange={event=>updateBeat({...beat,kind:event.target.value as Beat['kind']})}>{Object.entries(beatLabels).map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}</select></label>{field('节拍摘要／动作正文',beat.summary,4000,text=>updateBeat({...beat,summary:text}),5)}
          <ScreenplayTransferPane kind="beat" draft={current} sceneId={scene.id} beatId={beat.id} disabled={disabled} onTransfer={transfer}/>
          <div className="screenplay-draft-toolbar">{(['minMs','maxMs'] as const).map(name=><label key={name}>计划停顿 {name}（ms）<input type="number" min={0} max={Number.MAX_SAFE_INTEGER} step={1} value={beat.plannedPause[name]} disabled={disabled} onChange={event=>{const amount=event.currentTarget.valueAsNumber;if(Number.isSafeInteger(amount)&&amount>=0)updateBeat({...beat,plannedPause:{...beat.plannedPause,[name]:amount}});}}/></label>)}</div>
          <label className="screenplay-draft-field">来源类型<select value={beat.origin.kind} disabled={disabled} onChange={event=>updateBeat({...beat,origin:{...beat.origin,kind:event.target.value as Beat['origin']['kind']}})}><option value="adapted">改编</option><option value="invented">新增创作</option></select></label>{field('来源／创作理由（null 与空串分开保留）',beat.origin.reason??'',1000,text=>updateBeat({...beat,origin:{...beat.origin,reason:text}}))}<button type="button" disabled={disabled||beat.origin.reason===null} onClick={()=>updateBeat({...beat,origin:{...beat.origin,reason:null}})}>明确将来源理由设为 null</button>
          <p>对应原大纲节拍：{beat.outlineBeatIds.length===0?'未填写':''}</p><div className="screenplay-draft-toolbar">{beat.outlineBeatIds.map((id,index)=><span key={`${index}:${id}`}><code>{id}</code><button type="button" disabled={disabled} onClick={()=>updateBeat({...beat,outlineBeatIds:beat.outlineBeatIds.filter((_,at)=>at!==index)})}>移除此大纲引用</button></span>)}</div>{renderReferencePicker?.('outline_beats',row=>{if(beat.outlineBeatIds.includes(row.id)){setError('该原大纲节拍已被引用。');return;}if(beat.outlineBeatIds.length>=500){setError('大纲引用数已达到原契约上限。');return;}updateBeat({...beat,outlineBeatIds:[...beat.outlineBeatIds,row.id]});})}{renderCitationEditor?.(beat.id,beat.origin.citations,next=>updateBeat({...beat,origin:{...beat.origin,citations:next}}))}<details><summary>保留的来源引文</summary><pre>{JSON.stringify(beat.origin.citations,null,2)}</pre></details>
          <h4>台词 · 当前节拍 {beat.lines.length} 句</h4>{beat.lines.slice(linePage*PAGE,(linePage+1)*PAGE).map((line,offset)=>{const index=linePage*PAGE+offset;return <article tabIndex={-1} data-screenplay-line={line.id} {...searchMark('line',line.id)} {...orderMark('line',line.id)} className={`screenplay-draft-line${focused?.location.kind==='line'&&focused.location.lineId===line.id?' screenplay-draft-target':''}`} key={line.id}><header><strong>{index+1}. {voiceLabels[line.kind]}</strong><code>{line.id}</code></header><div className="screenplay-draft-toolbar"><label>声音<select value={line.kind} disabled={disabled} onChange={event=>updateLine(index,{...line,kind:event.target.value as Line['kind']})}>{Object.entries(voiceLabels).map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}</select></label><label>原生说话人 ID<input value={line.speakerId} maxLength={26} placeholder="需明确填写，不能以姓名代替" disabled={disabled} onChange={event=>updateLine(index,{...line,speakerId:event.target.value})}/></label><label>从本场景参与角色明确选说话人<select value={scene.characterIds.includes(line.speakerId)?line.speakerId:''} disabled={disabled} onChange={event=>{if(event.target.value)updateLine(index,{...line,speakerId:event.target.value});}}><option value="">请选择（原 ID 输入仍保留）</option>{[...new Set(scene.characterIds)].map(id=><option key={id} value={id}>{id}</option>)}</select></label></div>{field('完整台词',line.text,8000,text=>updateLine(index,{...line,text}),4)}{field('演绎说明',line.delivery,1000,text=>updateLine(index,{...line,delivery:text}),2)}<div className="screenplay-draft-toolbar"><button type="button" disabled={disabled||index===0} onClick={()=>updateBeat({...beat,lines:move(beat.lines,index,-1)})}>台词上移</button><button type="button" disabled={disabled||index+1===beat.lines.length} onClick={()=>updateBeat({...beat,lines:move(beat.lines,index,1)})}>台词下移</button><ScreenplayOrderPane draft={current} source={{kind:'line',sceneId:scene.id,beatId:beat.id,lineId:line.id}} disabled={disabled} onMove={reorder}/><ScreenplayRemovalPane draft={current} request={{kind:'line',sceneId:scene.id,beatId:beat.id,lineId:line.id}} disabled={disabled} onRemove={remove}/></div><ScreenplayTransferPane kind="line" draft={current} sceneId={scene.id} beatId={beat.id} lineId={line.id} disabled={disabled} onTransfer={transfer}/></article>;})}
          <div className="screenplay-draft-toolbar"><button type="button" disabled={disabled||linePage===0} onClick={()=>setPage(linePage-1)}>上一页台词</button><span>第 {linePage+1} / {lastPage+1} 页 · 每页最多 20 句，其他原句仍保留</span><button type="button" disabled={disabled||linePage===lastPage} onClick={()=>setPage(linePage+1)}>下一页台词</button><button type="button" disabled={disabled||current.scenes.reduce((sum,row)=>sum+row.beats.reduce((count,item)=>count+item.lines.length,0),0)>=8192} onClick={addLine}>增加一句台词</button></div>
        </>}
      </>}
      <div tabIndex={-1} data-screenplay-structure className={focused?.location.kind==='structure'||focused?.location.kind==='context'&&focused.location.section==='structure'?'screenplay-draft-target':undefined}>{renderStructureEditor?.(current,next=>update(next))}</div>
      <ScreenplayContinuityEditor {...(focused?.location.kind==='continuity'?{incomingFocus:{sequence:focused.sequence,index:focused.location.index,id:focused.location.id}}:focused?.location.kind==='context'&&focused.location.section==='continuity'?{incomingFocus:{sequence:focused.sequence,index:null,id:null}}:{})} draft={current} disabled={disabled} onChange={next=>update(next)} renderCharacterPicker={onChoose=>renderReferencePicker?.('characters',row=>onChoose(row.id))} {...(renderPreviousLedger?{renderPreviousLedger}:{})}/>
      <details><summary>保留的钩子、首集模块与连续性原记录</summary><p>移动／删除不替换这些引用；钩子及模块也可在结构编辑中明确修改，其他完整字段仍可编辑下方 JSON，随后重新载入和预览。</p><pre>{JSON.stringify({openingHook:current.openingHook,closingHook:current.closingHook,modules:current.modules,continuity:current.continuity},null,2)}</pre></details>
    </>}
  </section>;
}
