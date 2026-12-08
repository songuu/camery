import {useRef,useState} from 'react';
import type {EpisodeOutput} from '@camery/script/contracts';
import {reorderDevelopmentEpisodes,type DevelopmentEpisodeOrder} from './development-episode-order.js';
import './development-episode-order.css';

interface Props{output:EpisodeOutput;index:number;disabled:boolean;onMove:(from:number,to:number,expected:EpisodeOutput)=>boolean}
export function DevelopmentEpisodeMovePane(props:Props){
  const scope=useRef({output:props.output,index:props.index,key:0});
  if(scope.current.output!==props.output||scope.current.index!==props.index)scope.current={output:props.output,index:props.index,key:scope.current.key+1};
  return <MoveSession key={scope.current.key} {...props}/>;
}
function MoveSession(props:Props){
  const [target,setTarget]=useState(''),[preview,setPreview]=useState<{output:EpisodeOutput;from:number;to:number;plan:DevelopmentEpisodeOrder}|null>(null),[page,setPage]=useState(0),[error,setError]=useState('');
  const latest=useRef(props);latest.current=props;
  const selected=props.output.episodes[props.index],pages=Math.max(1,Math.ceil((preview?.plan.rows.length??0)/20)),position=Math.min(page,pages-1),start=position*20;
  function prepare(){
    const actual=latest.current;if(actual.disabled)return;
    const to=/^[1-9][0-9]*$/.test(target)?Number(target)-1:-1,plan=reorderDevelopmentEpisodes(actual.output,actual.index,to);
    if(!plan){setPreview(null);setError('请填写当前集数范围内的另一个目标位置，不自动修正为相近位置。');return;}
    setPreview({output:actual.output,from:actual.index,to,plan});setPage(0);setError('');
  }
  function apply(){
    const actual=latest.current;
    if(actual.disabled||!preview||actual.output!==preview.output||actual.index!==preview.from)return;
    if(!actual.onMove(preview.from,preview.to,preview.output))setError('当前分集草稿或编辑窗口已变化，本次没有调整顺序。请重新预览。');
  }
  return <section className="development-episode-move"><header><h4>调整这一集的位置</h4><span>本地分集草稿</span></header><p>当前原位置 {props.index+1} · 集号 {selected?.number} · {selected?.title||'（原标题为空）'}。移动后按新顺序将全部 {props.output.episodes.length} 集重新编号为 1–{props.output.episodes.length}，不改变集数或简报要求。</p>
    <div className="development-episode-move-controls"><label>新的顺序位置<input type="text" inputMode="numeric" maxLength={3} value={target} disabled={props.disabled||props.output.episodes.length<2} onChange={event=>{setTarget(event.target.value);setPreview(null);setError('');}}/></label><button type="button" disabled={props.disabled||props.output.episodes.length<2} onClick={prepare}>先预览新顺序与全部集号</button></div>
    {error&&<p className="development-episode-order-warning" role="alert">{error}</p>}{preview&&<section><p>以下按新顺序列出全部 {preview.plan.rows.length} 集。正文、人物和规则引用随原集保留，尚未保存为人审或正式分集。</p><div className="development-episode-order-table"><table><thead><tr><th scope="col">新位置／集号</th><th scope="col">原位置</th><th scope="col">原集号</th><th scope="col">原分集标题</th></tr></thead><tbody>{preview.plan.rows.slice(start,start+20).map(row=><tr key={row.fromIndex} className={row.fromIndex===preview.from?'is-moving':undefined}><td>{row.numberAfter}</td><td>{row.fromIndex+1}</td><td>{row.numberBefore}</td><td>{row.title||'（原标题为空）'}</td></tr>)}</tbody></table></div><nav aria-label="分集顺序预览分页"><button type="button" disabled={props.disabled||position===0} onClick={()=>setPage(position-1)}>上一页集号</button><span>{position+1} / {pages}</span><button type="button" disabled={props.disabled||position+1>=pages} onClick={()=>setPage(position+1)}>下一页集号</button></nav><p>确认只调整当前未保存分集稿。应用后仍需按原人物／规则及简报集数要求审阅；尚未继续改稿时可撤回本次调整。</p><button type="button" disabled={props.disabled} onClick={apply}>明确移动并按新顺序重编号全部分集</button><button type="button" disabled={props.disabled} onClick={()=>{setPreview(null);setError('');}}>取消本次顺序预览</button></section>}
  </section>;
}
