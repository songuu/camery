import {useEffect,useRef,useState} from 'react';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {WorkbenchSnapshotSchema,type WorkbenchState} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {ApiClient,ApiError} from './api.js';
import {sameAnchorHead} from './anchor-native-catalog.js';
import type {CastingPendingScope} from './anchor-casting-pending.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

type Appearance=ReturnType<typeof StoryboardPackageV09.shape.appearances.element.parse>;
export interface CastingAppearanceChoice{head:WorkbenchState;value:Appearance}
type Page={epoch:number;head:WorkbenchState;rows:Appearance[];total:number;nextCursor:string|null;cursors:Array<string|undefined>;index:number};
interface Props{client:ApiClient;scope:CastingPendingScope;active:boolean;blocked:boolean;onSelect:(value:CastingAppearanceChoice)=>void}
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({SCHEMA_UPGRADE_REQUIRED:'请先采用 v09 正式项目升级。',CONFLICT:'正式来源已变化，请明确重读第一页；没有更新已选造型。',SNAPSHOT_STALE:'原快照已变化，请明确重读正式造型。',BAD_RESPONSE:'返回目录未能对应原项目和版本。',INPUT_LIMIT:'完整造型记录超过页面预算，没有截断描述。'} as Record<string,string>)[code]??'暂时无法读取正式造型；没有提交图像准备或生成任务。';}

/** Actual adopted appearance directory. Never infers a root/character association from display names. */
export function CastingAppearancePicker({client,scope,active,blocked,onSelect}:Props){
  const key=JSON.stringify([scope,active,blocked]),binding=useRef({key,client,epoch:0,active,blocked});if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active,blocked};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null),[busy,setBusy]=useState(false),[page,setPage]=useState<Page|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setPage(null);setError(null);},[epoch]);
  async function load(cursor?:string,cursors:Array<string|undefined>=[undefined],index=0){
    if(!active||blocked||operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active||binding.current.blocked)return;const ticket={epoch,controller:new AbortController()};operation.current=ticket;setBusy(true);setError(null);
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.client===client&&binding.current.active&&!binding.current.blocked&&!ticket.controller.signal.aborted;
    try{
      const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!current())return;if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');if(cursor&&(!page||page.epoch!==epoch||!sameAnchorHead(head,page.head)))throw new ApiError('CONFLICT');
      const value=WorkbenchSnapshotSchema.parse(snapshotJson(await client.readWorkbenchSnapshot(scope.projectId,{collection:'appearances',expectedRevision:head.snapshotRevision,limit:20,...(cursor?{cursor}:{})},ticket.controller.signal),1_048_576,65536));if(!current())return;
      if(value.projectKey!==scope.projectId||value.projectId!==head.projectId||value.schemaVersion!==head.schemaVersion||value.snapshotRevision!==head.snapshotRevision||value.writeVersion!==head.writeVersion||value.scope.kind!=='project'||value.scope.id!==head.projectId||value.renditionId!==null||value.rows.some(row=>row.ref.collection!=='appearances')||value.counts.some(row=>row.collection!=='appearances'))throw new ApiError('BAD_RESPONSE');
      const rows=value.rows.map(row=>StoryboardPackageV09.shape.appearances.element.parse(row.value)),total=value.counts.find(row=>row.collection==='appearances')?.count??0;if(new Set(rows.map(row=>row.id)).size!==rows.length||total<rows.length)throw new ApiError('BAD_RESPONSE');
      freezeScreenplayPreparation(head);freezeScreenplayPreparation(rows);setPage({epoch:ticket.epoch,head,rows,total,nextCursor:value.nextCursor,cursors,index});
    }catch(problem){if(current())setError({epoch:ticket.epoch,text:message(problem)});}finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  const visible=active&&page?.epoch===epoch?page:null,disabled=!active||blocked||busy;
  return <section className="casting-appearance-picker" aria-label="正式造型图像来源"><h3>选择已采用的正式造型</h3><p>图像将使用这份完整造型描述和适用范围；角色身份仍由你明确选择的派生视图根图固定，不按名称自动配对。</p><button type="button" disabled={disabled} onClick={()=>{void load();}}>读取正式造型第一页</button>
    {visible&&<><p>共 {visible.total} 项 · 原快照 {visible.head.snapshotRevision} / 写版本 {visible.head.writeVersion}。</p><ul className="anchor-native-directory">{visible.rows.map(row=><li key={row.id}><div><strong>{row.label} · v{row.version}</strong><p>适用 {row.scene_ids.length} 场 · 已有图片引用 {row.reference_asset_ref_ids.length} 项（字节未读取）。</p><details><summary>完整正式描述和角色身份</summary><p>{row.description}</p><p>角色 <code>{row.character_id}</code></p></details></div><button type="button" disabled={disabled} onClick={()=>{if(operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active||binding.current.blocked)return;onSelect({head:visible.head,value:row});}}>选择此造型作为图像变体</button></li>)}</ul>{visible.rows.length===0&&<p>当前正式项目没有造型；请先提交并采用人审变体候选。</p>}<nav aria-label="正式造型来源分页"><button type="button" disabled={disabled||visible.index===0} onClick={()=>{const index=visible.index-1;void load(visible.cursors[index],visible.cursors.slice(0,index+1),index);}}>上一页</button><span>第 {visible.index+1} 页</span><button type="button" disabled={disabled||!visible.nextCursor} onClick={()=>{const cursor=visible.nextCursor;if(cursor)void load(cursor,[...visible.cursors,cursor],visible.index+1);}}>下一页</button></nav></>}
    {busy&&<p role="status">正在读取完整正式造型…</p>}{active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}
  </section>;
}
