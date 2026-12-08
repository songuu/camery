import {useEffect,useRef,useState} from 'react';
import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import type {ScreenplayReferenceCollection,ScreenplayReferencePage,ScreenplayReferenceRow} from '@camery/ir/screenplay-review';
import {ApiError,type ApiClient} from './api.js';

interface Props {client:ApiClient;source:ScreenplayRecordsHeader;tenantId:string;userId:string;collection:ScreenplayReferenceCollection;disabled:boolean;onChoose:(row:ScreenplayReferenceRow)=>void;onFailure:(problem:unknown)=>void}
interface Position {cursor:string|undefined;offset:number}
const names={characters:'原角色',locations:'原场地',outline_beats:'原大纲节拍'} as const;

export function ScreenplayReferencePicker(props:Props){
  const scope=JSON.stringify([props.tenantId,props.userId,props.source.projectKey,props.source.candidateId,props.source.candidateDigest,props.source.preparationDigest,props.source.contextDigest,props.source.reportDigest,props.collection]);
  const identity=useRef({scope,client:props.client,key:0});if(identity.current.scope!==scope||identity.current.client!==props.client)identity.current={scope,client:props.client,key:identity.current.key+1};
  return <ReferenceSession key={identity.current.key} {...props}/>;
}
function ReferenceSession({client,source,tenantId,userId,collection,disabled,onChoose,onFailure}:Props){
  const[search,setSearch]=useState(''),[page,setPage]=useState<{value:ScreenplayReferencePage;search:string;trail:readonly Position[];index:number}|null>(null),[reading,setReading]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(!disabled),epoch=useRef(0),controller=useRef<AbortController|null>(null),busy=useRef(false);visible.current=!disabled;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{controller.current?.abort();epoch.current++;busy.current=false;setReading(false);setPage(null);setError('');},[disabled]);
  async function read(position:Position={cursor:undefined,offset:0},trail:readonly Position[]=[position],index=0){
    if(!visible.current||busy.current)return;const captured=page;controller.current?.abort();const job=++epoch.current,abort=new AbortController();controller.current=abort;busy.current=true;setReading(true);setError('');
    const current=()=>alive.current&&visible.current&&epoch.current===job&&!abort.signal.aborted;
    try{
      const value=await client.screenplayReferenceCatalog(source.projectKey,{candidateId:source.candidateId,candidateDigest:source.candidateDigest,expectedPreparationDigest:source.preparationDigest,expectedContextDigest:source.contextDigest,expectedReportDigest:source.reportDigest,collection,search,...(position.cursor?{cursor:position.cursor}:{})},tenantId,userId,abort.signal);
      if(!current())return;
      if(value.items.length>0&&value.items[0]!.index!==position.offset||value.items.length===0&&position.offset!==0||position.cursor&&captured&&(value.catalogDigest!==captured.value.catalogDigest||value.total!==captured.value.total)||value.nextCursor!==null&&trail.slice(0,index+1).some(item=>item.cursor===value.nextCursor))throw new ApiError('BAD_RESPONSE');
      setPage({value,search,trail,index});
    }catch(problem){if(current()){setPage(null);const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='CONFLICT'?'原报告窗口已变化，请在原记录页明确重读，再载入编辑来源。':code==='BAD_RESPONSE'?'目录的来源、摘要或分页位置不一致，未提供可选引用。':'目录尚未可靠读取，请明确重试；不会从名称推断身份。');if(['UNAUTHENTICATED','FORBIDDEN'].includes(code))onFailure(problem);}}finally{if(current()){busy.current=false;setReading(false);}}
  }
  const shown=page?.search===search?page:null;
  return <details className="screenplay-reference-picker"><summary>从冻结上下文选择{names[collection]}</summary><p>这里只列原准备上下文的目录元信息；ID／版本来自真实原记录，不表示当前采用或新依赖已确认。</p><div className="screenplay-draft-toolbar"><label>名称／ID 搜索<input value={search} maxLength={120} disabled={disabled||reading} onChange={event=>{setSearch(event.target.value);setPage(null);setError('');}}/></label><button type="button" disabled={disabled||reading} onClick={()=>{void read();}}>明确读取目录</button></div>{error&&<p className="screenplay-draft-warning" role="alert">{error}</p>}
    {shown&&<><p>原上下文基线：{shown.value.baseCurrentness} · 匹配 {shown.value.total} 条 · 本页 {shown.value.items.length} 条。选择只修改本地草稿。</p>{shown.value.items.length===0?<p>没有匹配目录条目，不创建替代身份。</p>:shown.value.items.map(row=><div className="screenplay-reference-row" key={row.id}><span>{row.label}<code>{row.id} / v{row.version}{row.order===null?'':` · 原顺序 ${row.order}`}</code></span><button type="button" disabled={disabled||reading} onClick={()=>{if(visible.current&&!busy.current&&shown===page)onChoose(row);}}>选择此{names[collection]}</button></div>)}<div className="screenplay-draft-toolbar"><button type="button" disabled={disabled||reading||shown.index===0} onClick={()=>{const index=shown.index-1,position=shown.trail[index];if(position)void read(position,shown.trail,index);}}>上一页目录</button><span>第 {shown.index+1} 页</span><button type="button" disabled={disabled||reading||!shown.value.nextCursor} onClick={()=>{const cursor=shown.value.nextCursor,last=shown.value.items.at(-1);if(cursor&&last){const position={cursor,offset:last.index+1};void read(position,[...shown.trail.slice(0,shown.index+1),position],shown.index+1);}}}>下一页目录</button></div></>}
  </details>;
}
