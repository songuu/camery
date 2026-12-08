import {useEffect,useRef,useState} from 'react';
import type {AnchorCastingReceipt} from '@camery/ir/anchor-casting';
import type {AnchorCastingLaunchReceipt,AnchorCastingLaunchCommand} from '@camery/ir/anchor-casting-launch';
import type {AnchorCastingProgress} from '@camery/ir/anchor-casting-progress';
import {ApiClient,ApiError} from './api.js';
import type {CastingPending} from './anchor-casting-pending.js';
import {formatCastingAmount} from './AnchorCastingCatalogPane.js';
import {AnchorCastingImagesPane} from './AnchorCastingImagesPane.js';
import type {CastingSelectionOffer} from './AnchorCastingSelectionWorkspace.js';
import './anchor-casting-progress.css';

interface Props{client:ApiClient;entry:CastingPending;preparation:AnchorCastingReceipt;active:boolean;expectedCommand?:AnchorCastingLaunchCommand;selectionBlocked?:boolean;onSelect?:(input:CastingSelectionOffer)=>void}
const stages=[['permit','取得并发许可'],['submit','提交原候选'],['monitor','等待远端终态'],['release','释放许可记录'],['archive','保存候选媒体']] as const;
const states:Record<string,string>={not_recorded:'尚无记录',running:'记录为执行中',waiting:'等待中',completed:'已记录完成',failed:'未完成',unknown:'结果待对账',queued:'已排队',reconciling:'等待对账',succeeded:'任务已结束',cancelled:'已取消'};
function message(error:unknown){const code=error instanceof ApiError?error.code:'UNKNOWN';return ({NOT_FOUND:'尚未读到原启动或进度；这不证明此前启动没有发生。',BAD_RESPONSE:'原启动或进度与这份准备单不匹配，未显示该结果。',INVALID_REQUEST:'这份原启动与准备单未能完整对应，请保留原记录。',SOURCE_POLICY_MISSING:'宿主尚未提供此进度读取能力。',FORBIDDEN:'当前身份不能读取这份原任务。',UNAUTHENTICATED:'连接已失效，请回到原身份后恢复。',CANCELLED:'读取已取消；没有停止或撤销原任务。',HASH_FAILED:'进度摘要未能确认，保留原记录。'} as Record<string,string>)[code]??'本次未能读到完整进度；原任务没有被重启或取消。';}

/** Manual observations only. Scope/client/activity changes fence late reads; no polling, POST or synthetic preview. */
export function AnchorCastingProgressPane({client,entry,preparation,active,expectedCommand,selectionBlocked=false,onSelect}:Props){
  const key=JSON.stringify([entry.scope,preparation.recordDigest,preparation.preparation.digest,expectedCommand??null]),binding=useRef({key,client,active,epoch:0});
  if(binding.current.key!==key||binding.current.client!==client||binding.current.active!==active)binding.current={key,client,active,epoch:binding.current.epoch+1};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null);
  const [busy,setBusy]=useState(false),[view,setView]=useState<{epoch:number;launch:AnchorCastingLaunchReceipt;progress:AnchorCastingProgress|null}|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null),[notice,setNotice]=useState('');
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setView(null);setError(null);setNotice('');},[epoch]);
  const visible=active&&view?.epoch===epoch?view:null,working=busy&&operation.current?.epoch===epoch;
  async function read(){
    if(!active||binding.current.epoch!==epoch||binding.current.client!==client||operation.current)return;
    const ticket={epoch,controller:new AbortController()};operation.current=ticket;setBusy(true);setView(null);setError(null);setNotice('');
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.client===client&&binding.current.active&&!ticket.controller.signal.aborted;
    try{
      const launch=await client.readAnchorCastingLaunch(entry.scope.projectId,entry.command.preparationId,entry.scope.tenantId,entry.scope.userId,ticket.controller.signal);if(!current())return;
      const p=preparation.preparation,ref=launch.reference;
      if(ref.recordDigest!==preparation.recordDigest||ref.preparationDigest!==p.digest||ref.authorId!==p.authorId||ref.nativeTenantId!==p.source.nativeTenantId||ref.nativeProjectId!==p.source.projectId||expectedCommand!==undefined&&JSON.stringify(launch.command)!==JSON.stringify(expectedCommand))throw new ApiError('BAD_RESPONSE');
      setView({epoch:ticket.epoch,launch,progress:null});
      const progress=await client.readAnchorCastingProgress(entry.scope.projectId,launch,preparation,entry.scope.tenantId,entry.scope.userId,ticket.controller.signal);if(current())setView({epoch:ticket.epoch,launch,progress});
    }catch(problem){if(current())setError({epoch:ticket.epoch,text:message(problem)});}
    finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  function exportReference(){
    if(!visible||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active)return;
    try{const blob=new Blob([JSON.stringify(visible.launch.reference)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`anchor-casting-task-${visible.launch.command.launchId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}setNotice('已请求导出原任务引用；导出本身不会启动 worker。');}
    catch{setNotice('原任务引用未能导出，页面中的原记录仍保留。');}
  }
  const progress=visible?.progress,unknown=progress?.candidates.some(row=>Object.values(row.steps).includes('unknown'));
  return <section className="anchor-casting-progress" aria-label="原试镜任务进度"><header><span>CASTING / ORIGINAL RUN</span><h3>只看这一轮的真实记录</h3><p>启动受理、任务执行和图片归档分别记录。这里手动读取，不重新启动任务。</p></header>
    <button type="button" disabled={!active||working} onClick={()=>{void read();}}>{working?'读取原任务…':'读取原启动与当前进度'}</button>
    {!visible&&!working&&<p>尚未在此读取原启动；准备单保存不表示已经入队或生成。</p>}
    {visible&&<><p>原启动受理于 {visible.launch.createdAt}；当时预占 {formatCastingAmount(visible.launch.budget.reservedMicros,visible.launch.budget.currency)}。这是初始记录，当前费用与预算尚未读取。</p><button type="button" onClick={exportReference}>导出原任务引用给专用 worker</button>
      {!progress&&<p>原启动回执已读取，尚未取得完整当前进度。</p>}</>}
    {progress&&<><p className="anchor-casting-progress-observation">{states[progress.task.status]} · 读取于 {progress.observedAt} · 原任务 fence {progress.task.fence}</p>
      {progress.task.workflowResult&&<p>{progress.task.workflowResult==='archived'?'任务记录全部候选已有尺寸匹配的归档回执；此进度回执不含当前图片可用性、正式采用和费用。':'任务已结束，但本轮未全部得到尺寸匹配的归档结果。'}</p>}
      {unknown&&<p className="anchor-native-note">存在结果待对账的步骤。保留原启动，不新建一轮来替代未知调用。</p>}
      {progress.references.length>0&&<p>参考图传输记录：{progress.references.map(row=>`${row.slot}：${states[row.status]}`).join('；')}。这不证明远端输入现在仍可用。</p>}
      <div className="anchor-casting-progress-grid">{progress.candidates.map(row=><article key={row.id}><header><span>候选 {row.index+1}</span><h4>种子 {row.seed}</h4></header><dl>{stages.map(([name,label])=><div key={name}><dt>{label}</dt><dd>{states[row.steps[name]]}</dd></div>)}</dl>
        {row.submission?.state==='not_submitted'&&<p>原候选明确未提交。</p>}{row.terminal&&<p>远端记录：{row.terminal.state==='remote_succeeded'?'已完成':row.terminal.state==='remote_failed'?'执行失败':'输出数量不符合约定'}。</p>}
        {row.archive&&<p className="anchor-casting-progress-archive">归档回执已记录 · {row.archive.image.width} × {row.archive.image.height} · {row.archive.specification==='matched'?'尺寸符合':'尺寸不符'}。此回执不包含图片字节，可在下方单独读取原图。</p>}
        <details><summary>原候选标识与归档证据</summary><p><code>{row.id}</code></p>{row.archive&&<><p>归档于 {row.archive.archivedAt} · {row.archive.bytes} 字节 · {row.archive.image.mime}</p><p>SHA <code>{row.archive.sha256}</code></p></>}</details>
      </article>)}</div><p className="anchor-native-note">这是同一原任务的 journal 观察；当前图片字节需在下方单独读取，费用／预算和正式锚点采用均未读取。</p>
      <AnchorCastingImagesPane client={client} progress={progress} active={active} selectionBlocked={selectionBlocked} {...(onSelect?{onSelect:(candidateId:string)=>{if(binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active&&visible!==null&&visible.progress===progress&&!selectionBlocked)onSelect({entry,preparation,launch:visible.launch,progress,candidateId});}}:{})}/>
    </>}
    {active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}{notice&&active&&<p role="status">{notice}</p>}
  </section>;
}
