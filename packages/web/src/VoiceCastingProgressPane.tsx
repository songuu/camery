import {useEffect,useRef,useState} from 'react';
import type {VoiceCastingLaunchReceipt} from '@camery/ir/voice-casting-launch';
import type {VoiceCastingProgress} from '@camery/ir/voice-casting-progress';
import type {VoiceCastingReceipt} from '@camery/ir/voice-casting';
import type {VoiceCastingSelectionOffer} from './voice-casting-selection-pending.js';
import {ApiClient,ApiError} from './api.js';
import {captureVoiceCastingPreparationReceipt,type VoiceCastingPending} from './voice-casting-pending.js';
import {screenplayPreparationHash} from './screenplay-prepare-pending.js';
import {VoiceCastingAudioPane} from './VoiceCastingAudioPane.js';
import './anchor-casting-progress.css';

interface Props{client:ApiClient;entry:VoiceCastingPending;active:boolean;selectionBlocked?:boolean|undefined;onSelectionOffer?:((value:VoiceCastingSelectionOffer)=>void)|undefined}
const stages=[['permit','取得共享槽位'],['submit','提交原候选'],['monitor','读取远端终态'],['release','记录槽位释放'],['archive','归档实际音频']] as const;
const states:Record<string,string>={not_recorded:'尚无记录',running:'记录为执行中',waiting:'等待中',completed:'已记录完成',failed:'未完成',unknown:'结果待对账',queued:'已排队',reconciling:'等待对账',succeeded:'任务已结束',cancelled:'已取消'};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({NOT_FOUND:'尚未读到原准备、启动或进度；这不证明先前启动没有发生。',BAD_RESPONSE:'实际原回执或进度与完整原请求不匹配。',INVALID_REQUEST:'原回执未完整对应原请求，请保留原记录。',SOURCE_POLICY_MISSING:'当前宿主尚未提供此进度读取能力。',FORBIDDEN:'当前身份无法读取原任务。',UNAUTHENTICATED:'连接已失效，请回到原身份恢复。',CANCELLED:'读取已取消，没有停止原任务。'} as Record<string,string>)[code]??'本次进度读取未完成，原任务没有重启或取消。';}

/** Each observation starts from owned HTTP preparation/launch receipts, never a local recovery-file proof. */
export function VoiceCastingProgressPane({client,entry,active,selectionBlocked=false,onSelectionOffer}:Props){
  const key=JSON.stringify([entry.source.scope,entry.command.preparationId,entry.launch?.command??null]),binding=useRef({key,client,active,epoch:0});if(binding.current.key!==key||binding.current.client!==client||binding.current.active!==active)binding.current={key,client,active,epoch:binding.current.epoch+1};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null),[view,setView]=useState<{epoch:number;launch:VoiceCastingLaunchReceipt;preparation:VoiceCastingReceipt|null;progress:VoiceCastingProgress|null}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<{epoch:number;text:string}|null>(null),[notice,setNotice]=useState('');
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setView(null);setError(null);setNotice('');},[epoch]);
  async function read(){
    if(!active||binding.current.epoch!==epoch||binding.current.client!==client||operation.current)return;const ticket={epoch,controller:new AbortController()};operation.current=ticket;setBusy(true);setView(null);setError(null);setNotice('');
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active&&!ticket.controller.signal.aborted;
    try{
      const scope=entry.source.scope,launch=await client.readVoiceCastingLaunch(scope.projectId,entry.command.preparationId,scope.tenantId,scope.userId,ticket.controller.signal);if(!current())return;
      if(entry.launch&&await screenplayPreparationHash(launch.command)!==await screenplayPreparationHash(entry.launch.command))throw new ApiError('BAD_RESPONSE');if(!current())return;setView({epoch,launch,preparation:null,progress:null});
      const preparation=await captureVoiceCastingPreparationReceipt(await client.readVoiceCastingPreparation(scope.projectId,entry.command.preparationId,scope.tenantId,scope.userId,ticket.controller.signal),entry);if(!current())return;
      const progress=await client.readVoiceCastingProgress(scope.projectId,launch,preparation,scope.tenantId,scope.userId,ticket.controller.signal);if(current())setView({epoch,launch,preparation,progress});
    }catch(problem){if(current())setError({epoch,text:message(problem)});}finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  const visible=active&&view?.epoch===epoch?view:null,progress=visible?.progress,working=busy&&operation.current?.epoch===epoch;
  function exportReference(){if(!visible||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active)return;try{const url=URL.createObjectURL(new Blob([JSON.stringify(visible.launch.reference)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`voice-task-${visible.launch.command.launchId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}setNotice('已请求导出原任务引用，导出不会启动 worker。');}catch{setNotice('原任务引用未能导出，页面原记录仍保留。');}}
  return <section className="anchor-casting-progress" aria-label="原声音任务进度"><header><span>VOICE / ORIGINAL RUN</span><h3>从原回执读到真实进度</h3><p>启动、远端终态、归档和可播放字节分开读取。这里不会重新启动任务。</p></header><button type="button" disabled={!active||working} onClick={()=>{void read();}}>{working?'读取原声音任务…':'读取原启动与当前声音进度'}</button>
    {visible&&<><p>实际原启动受理于 {visible.launch.createdAt}，当时额度处于 held 预留；当前费用与额度状态尚未读取。</p><button type="button" onClick={exportReference}>导出实际原任务引用给专用 worker</button>{!progress&&<p>已取得原启动，尚未取得完整当前进度。</p>}</>}
    {progress&&<><p>{states[progress.task.status]} · 观察于 {progress.observedAt}</p>{progress.task.workflowResult&&<p>{progress.task.workflowResult==='archived'?'任务记录全部候选已有规格匹配的归档回执；当前音频字节尚须单独读取。':'任务已结束，本轮没有全部得到规格匹配的归档结果。'}</p>}{progress.candidates.some(row=>Object.values(row.steps).includes('unknown'))&&<p>存在结果待对账步骤。保留原启动，不以新一轮替代未知调用。</p>}{progress.references.length>0&&<p>参考音频：{progress.references.map(row=>`${row.role} / ${row.slot}：${states[row.status]}`).join('；')}。历史传输不证明输入此刻仍可用。</p>}
      <div className="anchor-casting-progress-grid">{progress.candidates.map(row=><article key={row.id}><h4>候选 {row.index+1} · {row.seed===null?'未提供种子':`种子 ${row.seed}`}</h4><dl>{stages.map(([name,label])=><div key={name}><dt>{label}</dt><dd>{states[row.steps[name]]}</dd></div>)}</dl>{row.submission?.state==='not_submitted'&&<p>原候选明确未提交。</p>}{row.terminal&&<p>远端记录：{row.terminal.state==='remote_succeeded'?'指定节点已完成':row.terminal.state==='remote_failed'?'执行失败':'指定音频输出不符'}。</p>}{row.archive&&<p>归档实测 {row.archive.audio.durationSeconds.toFixed(3)} 秒，{row.archive.audio.sampleRate} Hz / {row.archive.audio.channels} 声道 · {row.archive.specification==='matched'?'规格符合':'规格不符，保留原结果'}。</p>}<details><summary>完整原候选日志摘要</summary><pre>{JSON.stringify(row,null,2)}</pre></details></article>)}</div><VoiceCastingAudioPane client={client} progress={progress} active={active} selectionBlocked={selectionBlocked} onSelect={onSelectionOffer?candidateId=>{if(visible?.preparation&&visible.progress===progress&&binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active&&!selectionBlocked)onSelectionOffer({origin:entry,preparation:visible.preparation,launch:visible.launch,progress,candidateId});}:undefined}/>
    </>}{active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}{active&&notice&&<p role="status">{notice}</p>}<p className="anchor-native-note">手动读取，不自动轮询。进度、试听均不代表费用结算、声音权利或正式选音锁定完成。</p>
  </section>;
}
