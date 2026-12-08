import {useRef,useState} from 'react';
import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import type {ScreenplayTransferRequest} from './screenplay-draft-transfer.js';
import './screenplay-transfer.css';

type Scene=ScreenplayDraft['scenes'][number];
interface Common{draft:ScreenplayDraft;sceneId:string;beatId:string;disabled:boolean;onTransfer:(request:ScreenplayTransferRequest,expected:ScreenplayDraft)=>boolean}
type Props=Common&({kind:'beat'}|{kind:'line';lineId:string});
function TargetBeats({scene,excluded,chosen,disabled,onChoose}:{scene:Scene;excluded:string;chosen:string;disabled:boolean;onChoose:(id:string)=>void}){
  const [search,setSearch]=useState(''),[page,setPage]=useState(0);
  const rows=scene.beats.flatMap((beat,index)=>beat.id!==excluded&&(search===''||beat.id.includes(search)||beat.summary.includes(search))?[{beat,index}]:[]),pages=Math.max(1,Math.ceil(rows.length/20)),position=Math.min(page,pages-1);
  return <section className="screenplay-transfer-beats"><label>在目标场中查找节拍<input value={search} maxLength={120} disabled={disabled} onChange={event=>{setSearch(event.target.value);setPage(0);}}/></label><p>匹配 {rows.length} 拍，按原 ID 或摘要逐字搜索，每页 20 拍。</p>
    {rows.length===0&&<p>当前范围没有可用目标节拍，可换目标场景或搜索条件。</p>}{rows.slice(position*20,(position+1)*20).map(({beat,index})=><div key={beat.id}><span>原第 {index+1} 拍 · {beat.kind}<code>{beat.id}</code></span><button type="button" disabled={disabled} aria-pressed={chosen===beat.id} onClick={()=>onChoose(beat.id)}>选为目标节拍</button><details><summary>完整节拍摘要</summary><p className="screenplay-transfer-prose">{beat.summary||'（原摘要为空）'}</p></details></div>)}
    <nav aria-label="迁移目标节拍分页"><button type="button" disabled={disabled||position===0} onClick={()=>setPage(position-1)}>上一页目标</button><span>{position+1} / {pages}</span><button type="button" disabled={disabled||position+1>=pages} onClick={()=>setPage(position+1)}>下一页目标</button></nav>
  </section>;
}

/** Any draft change discards the uncommitted destination selection; transfer itself remains synchronous. */
export function ScreenplayTransferPane(props:Props){
  const source=JSON.stringify([props.kind,props.sceneId,props.beatId,props.kind==='line'?props.lineId:null]),scope=useRef({draft:props.draft,source,key:0});
  if(scope.current.draft!==props.draft||scope.current.source!==source)scope.current={draft:props.draft,source,key:scope.current.key+1};
  return <TransferDisclosure key={scope.current.key} {...props}/>;
}
function TransferDisclosure(props:Props){
  const [open,setOpen]=useState(false);
  return <details className="screenplay-transfer" onToggle={event=>setOpen(event.currentTarget.open)}><summary>{props.kind==='beat'?'将当前完整节拍移到另一个场景':'将这句完整台词移到另一个节拍'}</summary>{open&&<TransferForm {...props}/>}</details>;
}
function TransferForm(props:Props){
  const [targetSceneId,setTargetScene]=useState(''),[targetBeatId,setTargetBeat]=useState(''),[position,setPosition]=useState<''|'end'|'before'>(''),[before,setBefore]=useState(''),[error,setError]=useState('');
  const latest=useRef(props);latest.current=props;
  const sourceLineId=props.kind==='line'?props.lineId:null;
  const fromScene=props.draft.scenes.find(scene=>scene.id===props.sceneId),fromBeat=fromScene?.beats.find(beat=>beat.id===props.beatId),line=sourceLineId===null?null:fromBeat?.lines.find(row=>row.id===sourceLineId);
  const targetScene=props.draft.scenes.find(scene=>scene.id===targetSceneId),targetBeat=props.kind==='line'?targetScene?.beats.find(beat=>beat.id===targetBeatId):null;
  const targets:readonly {id:string}[]=props.kind==='beat'?(targetScene?.beats??[]):(targetBeat?.lines??[]),beforeIndex=/^[1-9][0-9]*$/.test(before)?Number(before)-1:-1,anchor=Number.isSafeInteger(beforeIndex)&&beforeIndex>=0?targets[beforeIndex]:undefined;
  const speakers=props.kind==='beat'?(fromBeat?.lines.map(row=>row.speakerId)??[]):line?[line.speakerId]:[],missing=[...new Set(speakers)].filter(id=>!targetScene?.characterIds.includes(id));
  const sourceReady=!!fromScene&&!!fromBeat&&(props.kind==='beat'||!!line),destinationReady=!!targetScene&&(props.kind==='beat'?targetScene.id!==props.sceneId:!!targetBeat&&targetBeat.id!==props.beatId),room=props.kind==='beat'?(targetScene?.beats.length??2048)<2048:(targetBeat?.lines.length??8192)<8192,keepsScene=props.kind==='line'||(fromScene?.beats.length??0)>1,canMove=!props.disabled&&sourceReady&&destinationReady&&room&&keepsScene&&(position==='end'||position==='before'&&anchor!==undefined);
  function move(){
    if(!canMove||latest.current!==props||!targetScene)return;
    const insertion=position==='end'?null:anchor?.id;if(insertion===undefined)return;
    const request:ScreenplayTransferRequest=props.kind==='beat'
      ?{kind:'beat',sceneId:props.sceneId,beatId:props.beatId,target:{sceneId:targetScene.id,beforeBeatId:insertion}}
      :{kind:'line',sceneId:props.sceneId,beatId:props.beatId,lineId:props.lineId,target:{sceneId:targetScene.id,beatId:targetBeatId,beforeLineId:insertion}};
    if(!props.onTransfer(request,props.draft))setError('当前稿或目标位置已变化，本次没有迁移。请重新选择实际目标。');
  }
  return <section><p>移动原对象，保留其 ID、正文、说话人和原引用。这里只修改当前未保存草稿，可以使用原“撤回上一步”；不会复制或删除关联声明。</p>
    {!keepsScene&&<p className="screenplay-transfer-warning">本场景只剩这一拍，不能迁成空场景。请先明确增加另一拍，再迁移。</p>}
    <label>目标场景<select value={targetSceneId} disabled={props.disabled} onChange={event=>{setTargetScene(event.target.value);setTargetBeat('');setPosition('');setBefore('');setError('');}}><option value="">请明确选择目标场景</option>{props.draft.scenes.map((scene,index)=>props.kind==='beat'&&scene.id===props.sceneId?null:<option key={scene.id} value={scene.id}>{index+1}. {scene.title||'（原场标题为空）'} · {scene.id}</option>)}</select></label>
    {props.kind==='line'&&targetScene&&<TargetBeats key={targetScene.id} scene={targetScene} excluded={props.beatId} chosen={targetBeatId} disabled={props.disabled} onChoose={id=>{setTargetBeat(id);setPosition('');setBefore('');setError('');}}/>}
    {destinationReady&&<><p>实际目标：{targetScene!.id}{targetBeat?` / ${targetBeat.id}`:''}，原有 {targets.length} {props.kind==='beat'?'拍':'句'}。</p><label>插入位置<select value={position} disabled={props.disabled} onChange={event=>{setPosition(event.target.value as typeof position);setBefore('');setError('');}}><option value="">请明确选择插入位置</option><option value="end">目标末尾</option><option value="before" disabled={targets.length===0}>指定原条目之前</option></select></label>
      {position==='before'&&<><label>目标原条目序号（1–{targets.length}）<input type="text" inputMode="numeric" value={before} maxLength={10} disabled={props.disabled} onChange={event=>{setBefore(event.target.value);setError('');}}/></label>{anchor?<p>将插在实际原 ID <code>{anchor.id}</code> 之前。</p>:<p>请填写目标中仍存在的原序号，未按相近位置猜测。</p>}</>}
      {!room&&<p className="screenplay-transfer-warning">目标已达到原条目数量上限，请选择另一位置。</p>}{missing.length>0&&<section className="screenplay-transfer-warning"><p>目标场参与列表未列出 {missing.length} 个原说话人 ID。迁移不自动补角色，后续需明确修订参与列表并重新预览。</p><details><summary>全部未列出的原说话人 ID</summary><pre>{JSON.stringify(missing,null,2)}</pre></details></section>}
    </>}
    <p>目标节拍类别、来源／引文、钩子、首集模块及四账声明均不自动改写。迁移后的场景参与、顺序和证据仍需原整稿重新预览与审阅。</p>{error&&<p className="screenplay-transfer-warning" role="alert">{error}</p>}<button type="button" disabled={!canMove} onClick={move}>明确移动这一{props.kind==='beat'?'完整节拍':'句原台词'}</button>
  </section>;
}
