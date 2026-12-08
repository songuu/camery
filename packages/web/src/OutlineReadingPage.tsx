import {useState,type ReactNode} from 'react';

/** Read the complete original list in bounded pages without sorting or deduplicating references. */
export function OutlineReadingPage<T>({items,label,interactive,children}:{items:readonly T[];label:string;interactive:boolean;children:(item:T,index:number)=>ReactNode}){
  const [page,setPage]=useState(0),pages=Math.max(1,Math.ceil(items.length/20)),position=Math.min(page,pages-1),start=position*20;
  return <><ol start={start+1}>{items.slice(start,start+20).map((item,index)=><li key={start+index}>{children(item,start+index)}</li>)}</ol>{pages>1&&<nav aria-label={`${label}分页`}><button type="button" disabled={!interactive||position===0} onClick={()=>setPage(position-1)}>上一组{label}</button><span>{position+1} / {pages} · 每组 20 项</span><button type="button" disabled={!interactive||position+1>=pages} onClick={()=>setPage(position+1)}>下一组{label}</button></nav>}</>;
}
