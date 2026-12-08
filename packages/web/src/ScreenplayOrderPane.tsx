import {useRef,useState} from 'react';
import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {prepareScreenplayOrder,type ScreenplayOrderRequest,type ScreenplayOrderSource,type ScreenplayOrderResult} from './screenplay-draft-order.js';
import './screenplay-order.css';

interface Props{draft:ScreenplayDraft;source:ScreenplayOrderSource;disabled:boolean;onMove:(request:ScreenplayOrderRequest,expected:ScreenplayDraft)=>boolean}
export const screenplayOrderReasons={ambiguous_ids:'当前稿的局部 ID 不唯一，不能可靠移动原对象。',missing_source:'原条目已不在当前稿中，请重新选择。',invalid_position:'目标必须是同一容器中的实际最终序号，没有按相近位置猜测。',same_position:'原条目已经位于这一序号，无需修改草稿。'} as const;
const names={scene:'场景',beat:'节拍',line:'台词'} as const;
export function ScreenplayOrderPane(props:Props){
  const [open,setOpen]=useState(false),sourceKey=JSON.stringify(props.source),owner=useRef({draft:props.draft,sourceKey,key:0});
  if(owner.current.draft!==props.draft||owner.current.sourceKey!==sourceKey)owner.current={draft:props.draft,sourceKey,key:owner.current.key+1};
  return <details className="screenplay-order" onToggle={event=>setOpen(event.currentTarget.open)}><summary>将这一{names[props.source.kind]}移到指定最终序号</summary>{open&&<OrderSession key={owner.current.key} {...props}/>}</details>;
}
function OrderSession(props:Props){
  const [position,setPosition]=useState(''),[captured,setCaptured]=useState<{draft:ScreenplayDraft;request:ScreenplayOrderRequest;value:ScreenplayOrderResult}|null>(null),[page,setPage]=useState(0),[raw,setRaw]=useState(false),[error,setError]=useState('');
  const latest=useRef(props);latest.current=props;
  const result=captured?.draft===props.draft?captured.value:null,ready=result?.status==='ready'?result:null,pages=Math.max(1,Math.ceil((ready?.affected.length??0)/20)),index=Math.min(page,pages-1);
  function preview(){
    const actual=latest.current;if(actual.disabled)return;
    const ordinal=/^[1-9][0-9]{0,4}$/.test(position)?Number(position):-1,request={...actual.source,toIndex:ordinal-1};
    setCaptured({draft:actual.draft,request,value:prepareScreenplayOrder(actual.draft,request)});setPage(0);setRaw(false);setError('');
  }
  function apply(){
    const actual=latest.current;if(actual.disabled||!captured||captured.draft!==actual.draft||result?.status!=='ready'||JSON.stringify({...actual.source,toIndex:captured.request.toIndex})!==JSON.stringify(captured.request))return;
    if(!actual.onMove(captured.request,captured.draft))setError('原稿、条目或编辑窗口已变化，本次没有移动。请重新预览实际顺序。');
  }
  return <section><p>只在原场景列表、原场内节拍列表或原拍内台词列表中移动完整对象；跨场／跨拍请用原迁移入口。序号是移动完成后的最终位置，不是指定原条目之前。</p><label>移动后的最终序号（从 1 开始）<input type="text" inputMode="numeric" value={position} maxLength={5} disabled={props.disabled} onChange={event=>{setPosition(event.target.value);setCaptured(null);setError('');}}/></label><button type="button" disabled={props.disabled} onClick={preview}>预览原位置与移动后顺序</button>
    {result?.status==='unavailable'&&<p className="screenplay-order-warning">{screenplayOrderReasons[result.reason]}</p>}{ready&&<><p>原 ID <code>{ready.sourceId}</code>：第 {ready.fromIndex+1} 位 → 最终第 {ready.toIndex+1} 位；原容器共 {ready.count} 项，共 {ready.affected.length} 项位置变化。完整对象、全部子项及原引用保留。</p><table><caption>只列实际位置变化的原条目，每组 20 项，按移动后的真实顺序。</caption><thead><tr><th scope="col">原序号</th><th scope="col">新序号</th><th scope="col">实际原 ID</th></tr></thead><tbody>{ready.affected.slice(index*20,index*20+20).map(item=><tr key={item.id}><td>{item.oldIndex+1}</td><td>{item.newIndex+1}</td><td><code>{item.id}</code>{item.id===ready.sourceId?' · 本次移动':''}</td></tr>)}</tbody></table><nav aria-label="剧本顺序影响分页"><button type="button" disabled={props.disabled||index===0} onClick={()=>setPage(index-1)}>上一组位置</button><span>{index+1} / {pages}</span><button type="button" disabled={props.disabled||index+1>=pages} onClick={()=>setPage(index+1)}>下一组位置</button></nav><details onToggle={event=>setRaw(event.currentTarget.open)}><summary>本次移动的完整原对象</summary>{raw&&<pre>{JSON.stringify(ready.sourceValue,null,2)}</pre>}</details><p>钩子、首集模块、大纲引用、四账声明与因果顺序不自动改写。确认只修改本地草稿，可用原“撤回上一步”；实际结构与连贯性仍需重新预览。</p><button type="button" disabled={props.disabled} onClick={apply}>明确移动到最终第 {ready.toIndex+1} 位</button></>}{error&&<p className="screenplay-order-warning" role="alert">{error}</p>}
  </section>;
}
