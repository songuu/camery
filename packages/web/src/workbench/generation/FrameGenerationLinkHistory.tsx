import {useEffect,useRef,useState} from 'react';
import type {z} from 'zod';
import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import type {WorkbenchGenerationLinkPageSchema,WorkbenchGenerationLinkHeader} from '@camery/ir/workbench-generation-link';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiClient,ApiError,type Identity} from '../../api.js';

type Page={value:z.infer<typeof WorkbenchGenerationLinkPageSchema>;cursors:Array<string|undefined>;index:number;epoch:number};
interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;draft:WorkbenchDraft;readBlocked:boolean;onRead:(header:WorkbenchGenerationLinkHeader)=>void}
/** Read metadata for every registered revision, so later edits do not hide an older immutable preparation intent. */
export function FrameGenerationLinkHistory({client,identity,generation,projectId,active,blocked,draft,readBlocked,onRead}:Props){
  const key=JSON.stringify([identity?.tenantId,identity?.userId,projectId,generation,draft.draftId,draft.draftRevision,draft.target]);
  const live=useRef({key,client,active,blocked,epoch:0});if(live.current.key!==key||live.current.client!==client)live.current={key,client,active,blocked,epoch:live.current.epoch+1};else live.current={...live.current,active,blocked};
  const epoch=live.current.epoch,alive=useRef(false),operation=useRef<AbortController|null>(null),[page,setPage]=useState<Page|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.abort();};},[]);
  useEffect(()=>{operation.current?.abort();operation.current=null;setBusy(false);setError('');setPage(null);},[epoch]);
  useEffect(()=>{if(!active||blocked){operation.current?.abort();operation.current=null;setBusy(false);}},[active,blocked]);
  async function read(index:number){const now=live.current;if(!alive.current||!now.active||now.blocked||!now.client||!identity||operation.current)return;const prior=page?.epoch===now.epoch?page:null;if(index>0&&(!prior||!prior.cursors[index]))return;const cursor=index===0?undefined:prior!.cursors[index],controller=new AbortController(),ticket={epoch:now.epoch,client:now.client,identity:{tenantId:identity.tenantId,userId:identity.userId}};operation.current=controller;setBusy(true);setError('');
    const current=()=>alive.current&&operation.current===controller&&live.current.epoch===ticket.epoch&&live.current.client===ticket.client&&live.current.active&&!live.current.blocked&&!controller.signal.aborted;
    try{const value=await ticket.client.listWorkbenchGenerationLinks(projectId,{draftId:draft.draftId,...(cursor?{cursor}:{}),limit:20},ticket.identity,controller.signal);if(!current())return;if(!jsonEqual(value.target,draft.target))throw new ApiError('BAD_RESPONSE');const cursors=index===0?[undefined]:[...prior!.cursors];cursors.length=index+1;if(value.nextCursor)cursors.push(value.nextCursor);setPage({value,cursors,index,epoch:ticket.epoch});}catch{if(current())setError('原关联目录读取未完成，上次页面保留；没有登记或执行生成。');}finally{if(operation.current===controller){operation.current=null;if(alive.current)setBusy(false);}}
  }
  const shown=page?.epoch===epoch?page:null,disabled=!active||blocked||busy||!client||!identity;
  return <section className="frame-generation-copy" aria-label="作者稿历次生成关联"><h4>此稿历次修订的准备原关联</h4><button type="button" disabled={disabled} onClick={()=>{void read(0);}}>只读列出原关联目录</button>{shown&&<><p>当前服务器稿修订 {draft.draftRevision}；下列为实际已登记的各修订。目录只含身份与摘要元数据，完整模式版本和冻结输入须另行读取。</p><ol>{shown.value.items.map(row=><li key={row.linkId}><p>原修订 {row.draftRevision} · {row.mode.id} · 模式摘要 {row.mode.digest} · {row.createdAt}</p><small>关联 {row.linkId} · 原正文 {row.bodyDigest}</small><button type="button" disabled={disabled||readBlocked} onClick={()=>onRead(row)}>读取此原修订的完整关联</button></li>)}</ol>{!shown.value.items.length&&<p>此目录未列出原关联；没有补登记，也不据此推定外部执行状态。</p>}<nav aria-label="历次生成原关联分页"><button type="button" disabled={disabled||shown.index===0} onClick={()=>{void read(shown.index-1);}}>上一页原关联</button><span>第 {shown.index+1} 页</span><button type="button" disabled={disabled||!shown.value.nextCursor} onClick={()=>{void read(shown.index+1);}}>下一页原关联</button></nav></>}{error&&<p role="alert">{error}</p>}</section>;
}
