import {useEffect,useRef,useState} from 'react';
import type {SceneFrameContext,SceneFrameContextCommand} from '@camery/ir/scene-frame-context';
import type {WorkbenchState} from '@camery/ir/workbench';
import {ApiClient,ApiError} from './api.js';
import {sameAnchorHead,type AnchorCatalogRow,type NativeAnchor} from './anchor-native-catalog.js';

interface Props{client:ApiClient;projectId:string;head:WorkbenchState;target:SceneFrameContextCommand['target'];selected:AnchorCatalogRow|null;active:boolean;blocked:boolean;onClose:()=>void}
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({CONFLICT:'正式状态或固定来源已变化。原选择保留；如需旧来源，请明确保留，或从新基线重新打开。',SNAPSHOT_STALE:'原快照已变化，请从新的正式基线重新打开。',INVALID_INPUT:'需要完整的场景根；请核对场次、地点和轴线，并选择对应类别的画风／道具。',NOT_FOUND:'原生对象或所选确切历史不存在。',INPUT_LIMIT:'完整上下文超过预算，没有截断字段。',BAD_RESPONSE:'返回内容没有绑定本次完整选择。'} as Record<string,string>)[code]??'画面上下文读取未完成；没有生成或写入内容。';}

/** Disposable read-only preview. Original write/paid-command owners remain in their existing workspaces. */
export function SceneFrameContextPane({client,projectId,head,target,selected,active,blocked,onClose}:Props){
  const key=JSON.stringify([projectId,head.projectId,head.snapshotRevision,head.writeVersion,target,active,blocked]),binding=useRef({key,client,epoch:0,active,blocked});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active,blocked};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null),revision=useRef(0);
  const [style,setStyle]=useState<NativeAnchor|null>(null),[props,setProps]=useState<NativeAnchor[]>([]),[retain,setRetain]=useState(false),[reason,setReason]=useState('');
  const [result,setResult]=useState<{epoch:number;value:SceneFrameContext}|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null),[busy,setBusy]=useState(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setResult(null);setError(null);},[epoch]);
  function changed(){revision.current++;setResult(null);setError(null);}
  const candidate=selected?.collection==='anchors'?selected.value:null,disabled=!active||blocked||busy;
  function add(){
    if(disabled||operation.current||!candidate)return;
    if(candidate.kind==='style'){changed();setStyle(candidate);}
    else if(candidate.kind==='prop'){
      const exists=props.some(root=>root.id===candidate.id);if(!exists&&props.length>=16)return;
      changed();setProps(exists?props.map(root=>root.id===candidate.id?candidate:root):[...props,candidate]);
    }
  }
  async function read(){
    if(disabled||operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active||binding.current.blocked||retain&&!reason.trim())return;
    const ticket={epoch,controller:new AbortController()},atRevision=revision.current;operation.current=ticket;setBusy(true);setError(null);setResult(null);
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active&&!binding.current.blocked&&revision.current===atRevision&&!ticket.controller.signal.aborted;
    const pin=(root:NativeAnchor)=>({id:root.id,version:root.version});
    const command:SceneFrameContextCommand={expectedProjectId:head.projectId,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,target,style:style?pin(style):null,props:props.map(pin),...(retain?{retainedSources:[{pin:{collection:target.kind==='root'?'anchors':'anchor_views',id:target.id,version:target.version},reason:reason.trim()}]}:{})};
    try{
      const actual=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!current())return;if(!sameAnchorHead(actual,head))throw new ApiError('CONFLICT');
      const value=await client.readSceneFrameContext(projectId,command,ticket.controller.signal);if(!current())return;setResult({epoch,value});
    }catch(problem){if(current())setError({epoch,text:message(problem)});}finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  const visible=active&&result?.epoch===epoch?result.value:null;
  return <section className="scene-frame-context"><header><h3>画面构图上下文</h3><p>固定 {target.kind} <code>{target.id} / v{target.version}</code> · 原快照／写版本 {head.snapshotRevision}/{head.writeVersion}。只读取来源与完整分层文字；未选择模型。</p><button type="button" onClick={onClose}>关闭只读预览</button></header>
    <fieldset disabled={disabled}><legend>明确选择本次画风和道具</legend><p>在上方同一正式基线的根锚点目录选择画风或道具，再明确加入。换页、选中行不会自动改本次选择。</p>
      {candidate&&(candidate.kind==='style'||candidate.kind==='prop')?<button type="button" disabled={candidate.kind==='prop'&&props.length>=16&&!props.some(root=>root.id===candidate.id)} onClick={add}>{candidate.kind==='style'?'使用所选画风':'加入／替换所选道具'}：{candidate.label} / v{candidate.version}</button>:<p>当前目录未选中可加入的画风／道具根。</p>}
      {style?<p>画风：{style.label} / v{style.version} <button type="button" onClick={()=>{changed();setStyle(null);}}>明确移除画风</button></p>:<p>未选画风；不会补入默认画风。</p>}
      <ol>{props.map(root=><li key={root.id}>{root.label} / v{root.version} <code>{root.id}</code><button type="button" onClick={()=>{changed();setProps(props.filter(prop=>prop.id!==root.id));}}>明确移除此道具</button></li>)}</ol><p>道具 {props.length}/16 项。</p>
      <label className="anchor-native-retention-choice"><input type="checkbox" checked={retain} onChange={event=>{changed();setRetain(event.target.checked);}}/><span>明确保留本根／派生的确切来源树，包括固定的旧场次、地点和媒体声明；由服务端历史读取。</span></label>{retain&&<label>保留理由<textarea value={reason} maxLength={500} onChange={event=>{changed();setReason(event.target.value);}}/></label>}
      <button type="button" disabled={retain&&!reason.trim()} onClick={()=>{void read();}}>读取完整画面上下文</button>
    </fieldset>
    {visible&&<section className="scene-frame-context-result"><h4>{visible.scene.title} · {visible.location.name}</h4><p>轴线：{visible.axis.from.label} → {visible.axis.to.label}；{visible.axis.description}</p><h5>场景与道具</h5><p>{visible.sections.appearance}</p>{visible.sections.camera&&<><h5>视图方向</h5><p>{visible.sections.camera}</p></>}<h5>本场光线</h5><p>{visible.sections.dramaticLighting}</p>{visible.sections.style&&<><h5>画面画风</h5><p>{visible.sections.style}</p></>}<details><summary>完整来源版本与读取声明</summary><pre>{JSON.stringify(visible,null,2)}</pre></details><p>这是实际原生来源的文字上下文；尚未编译模型提示词、生成媒体、预留费用或改动正式内容。</p></section>}
    {busy&&<p role="status">正在读取原生来源上下文…</p>}{active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}
  </section>;
}
