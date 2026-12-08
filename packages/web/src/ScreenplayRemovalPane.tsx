import {useRef,useState} from 'react';
import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {prepareScreenplayRemoval,type ScreenplayRemovalRequest,type ScreenplayRemovalResult} from './screenplay-draft-removal.js';
import './screenplay-removal.css';

interface Props{draft:ScreenplayDraft;request:ScreenplayRemovalRequest;disabled:boolean;onRemove:(request:ScreenplayRemovalRequest,expected:ScreenplayDraft)=>boolean}
const names={scene:'本场景及其全部节拍／台词',beat:'本节拍及其全部台词',line:'本句台词'} as const;
export const screenplayRemovalReasons={ambiguous_ids:'当前稿的局部 ID 不唯一，不能可靠列出原删除范围。',missing_source:'待移除的原条目已不在当前稿中，请重新读取实际条目。',last_scene:'本稿至少保留一场，不能移除最后的场景。',last_beat:'本场至少保留一拍，不能移除最后的节拍。'} as const;
export function ScreenplayRemovalPane(props:Props){
  const requestKey=JSON.stringify(props.request),scope=useRef({draft:props.draft,requestKey,key:0});
  if(scope.current.draft!==props.draft||scope.current.requestKey!==requestKey)scope.current={draft:props.draft,requestKey,key:scope.current.key+1};
  return <RemovalSession key={scope.current.key} {...props}/>;
}
function RemovalSession(props:Props){
  const [captured,setCaptured]=useState<{draft:ScreenplayDraft;request:ScreenplayRemovalRequest;value:ScreenplayRemovalResult}|null>(null),[page,setPage]=useState(0),[raw,setRaw]=useState(false),[error,setError]=useState('');
  const latest=useRef(props);latest.current=props;
  const result=captured?.draft===props.draft?captured.value:null,ready=result?.status==='ready'?result:null,pages=Math.max(1,Math.ceil((ready?.references.length??0)/20)),position=Math.min(page,pages-1),start=position*20;
  function preview(){
    const actual=latest.current;if(actual.disabled)return;
    setCaptured({draft:actual.draft,request:{...actual.request},value:prepareScreenplayRemoval(actual.draft,actual.request)});setPage(0);setRaw(false);setError('');
  }
  function remove(){
    const actual=latest.current;
    if(actual.disabled||!captured||captured.draft!==actual.draft||result?.status!=='ready'||JSON.stringify(captured.request)!==JSON.stringify(actual.request))return;
    if(!actual.onRemove(captured.request,captured.draft))setError('原整稿或选择已变化，本次没有移除。请重新查看原条目的影响。');
  }
  return <div className={`screenplay-removal${result?' is-open':''}`}><button type="button" disabled={props.disabled} onClick={preview}>查看移除{names[props.request.kind]}的影响</button>
    {result&&<section className="screenplay-removal-preview"><header><h4>移除前，先看原引用。</h4><button type="button" disabled={props.disabled} onClick={()=>{setCaptured(null);setRaw(false);setError('');}}>取消本次移除意图</button></header>
      {result.status==='unavailable'?<p className="screenplay-removal-warning">{screenplayRemovalReasons[result.reason]}</p>:<><p>将从当前本地草稿移除 <strong>{result.counts.scenes}</strong> 场、<strong>{result.counts.beats}</strong> 拍、<strong>{result.counts.lines}</strong> 句。原目标 ID：<code>{result.sourceId}</code>。</p>
        <p>开场钩子、集末卡点、首集模块或本稿四账证据中，共 <strong>{result.references.length}</strong> 处原引用会失去本地目标；这些引用将原样保留，需随后明确修订并重新预览。</p>
        {result.references.length===0?<p>这四类本地引用中未找到指向待移除条目的项。本页没有读取正式版本或下游依赖。</p>:<><ol start={start+1}>{result.references.slice(start,start+20).map((reference,index)=><li key={reference.path}><strong>{start+index+1}. {reference.label}</strong><code>{reference.path}</code>{reference.ownerId!==null&&<p>原引用所属 ID：{reference.ownerId}</p>}<p>指向 {reference.targetKind} · {reference.targetId}</p></li>)}</ol><nav aria-label="移除影响引用分页"><button type="button" disabled={props.disabled||position===0} onClick={()=>setPage(position-1)}>上一页引用</button><span>{position+1} / {pages} · 每页 20 处</span><button type="button" disabled={props.disabled||position+1>=pages} onClick={()=>setPage(position+1)}>下一页引用</button></nav></>}
        <details onToggle={event=>setRaw(event.currentTarget.open)}><summary>完整待移除原条目 JSON</summary>{raw&&<pre>{JSON.stringify(result.sourceValue,null,2)}</pre>}</details><p>确认仅删除这部分草稿正文，不自动删声明、补引用、改派角色、保存人审或采用正式内容。可使用原“撤回上一步”恢复正文；实际结构和连贯性仍需重新预览。</p><button type="button" className="screenplay-removal-confirm" disabled={props.disabled} onClick={remove}>明确移除{names[props.request.kind]}，保留原引用待修订</button>
      </>}{error&&<p className="screenplay-removal-warning" role="alert">{error}</p>}
    </section>}
  </div>;
}
