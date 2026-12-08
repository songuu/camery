import {useEffect,useRef,useState} from 'react';
import {GENERATION_MEDIA_BYTES,type GenerationArchive,type GenerationMediaManifest} from '@camery/ir/generation-media';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError,type ApiClient,type Identity} from '../../api.js';
import {assertTaskSnapshotContinues} from './generation-task-data.js';
import {captureGenerationComparison,checkGenerationComparisonObservation,readGenerationComparison,exportGenerationComparison,type GenerationComparisonObservation,type GenerationComparisonReport} from './comparison-data.js';
import {reviewDecisionNames,reviewReasonNames,reviewNextNames} from './review-labels.js';

type Slot={observation:GenerationComparisonObservation;blob:Blob|null;url:string|null;online:boolean};
type Slots=[Slot|null,Slot|null];
interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;onReadGeneration:(id:string)=>void}
function message(problem:unknown){return ({INPUT_LIMIT:'两张对照原图合计最多64MiB，或完整出片记录超出768KiB；现有记录保留。',BAD_RESPONSE:'原任务、归档、审阅或完整摘要不一致，现有对照保留。',INVALID_REQUEST:'请先移出当前对照，再读取完整记录；记录须属于当前作者和项目。',CONFLICT:'原任务观察未延续已有事实，没有改写对照。',SOURCE_POLICY_MISSING:'当前连接尚未提供所需原任务读取服务。'} as Record<string,string>)[problem instanceof ApiError?problem.code:'']??'这次原图／出片记录尚未读完，已有对照保留。';}

/** Comparison observations never become selection commands, review baselines or native publication inputs. */
export function useGenerationComparison({client,identity,generation,projectId,active,blocked,onReadGeneration}:Props){
  const scope=identity&&projectId?{tenantId:identity.tenantId,projectId,authorId:identity.userId}:null,key=JSON.stringify([scope,generation]);
  const live=useRef({client,key,scope,active,blocked,epoch:0});if(live.current.client!==client||live.current.key!==key)live.current={client,key,scope,active,blocked,epoch:live.current.epoch+1};else live.current={...live.current,scope,active,blocked};const epoch=live.current.epoch;
  const alive=useRef(false),slotsRef=useRef<Slots>([null,null]),operation=useRef<AbortController|null>(null),[slots,setSlots]=useState<{epoch:number;value:Slots}>({epoch,value:[null,null]}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  function retain(value:Slots){const old=slotsRef.current;slotsRef.current=value;setSlots({epoch:live.current.epoch,value});for(const slot of old)if(slot?.url&&!value.some(next=>next?.url===slot.url))URL.revokeObjectURL(slot.url);}
  function abort(){const controller=operation.current;if(controller){controller.abort();operation.current=null;if(alive.current)setBusy(false);}}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.abort();for(const slot of slotsRef.current)if(slot?.url)URL.revokeObjectURL(slot.url);};},[]);
  useEffect(()=>{abort();retain([null,null]);setError('');setNotice('');},[client,key]);
  useEffect(()=>{if(!active||blocked)abort();},[active,blocked]);
  const shown=slots.epoch===epoch?slots.value:[null,null] as Slots,disabled=!active||blocked||busy||!scope||!client;
  function begin(){const now=live.current;if(!alive.current||!now.active||now.blocked||!now.client||!now.scope||operation.current)return null;const controller=new AbortController();operation.current=controller;setBusy(true);setError('');return {...now,client:now.client,scope:now.scope,controller};}
  function current(ticket:NonNullable<ReturnType<typeof begin>>){return alive.current&&live.current.epoch===ticket.epoch&&live.current.client===ticket.client&&live.current.active&&!live.current.blocked&&operation.current===ticket.controller&&!ticket.controller.signal.aborted;}
  function finish(ticket:NonNullable<ReturnType<typeof begin>>){ticket.controller.abort();if(operation.current===ticket.controller){operation.current=null;if(alive.current)setBusy(false);}}
  async function observe(ticket:NonNullable<ReturnType<typeof begin>>,archive:GenerationArchive,manifest:GenerationMediaManifest,reviewAvailable:boolean){
    const identity={tenantId:ticket.scope.tenantId,userId:ticket.scope.authorId};
    const task=await ticket.client.readGenerationTaskSnapshot(ticket.scope.projectId,{generationId:archive.generationId},identity,ticket.controller.signal);
    if(!current(ticket))throw new ApiError('CANCELLED');
    const review=reviewAvailable?await ticket.client.readGenerationCandidateReview(ticket.scope.projectId,{generationId:archive.generationId,candidateId:archive.candidateId,archiveDigest:archive.digest},identity,ticket.controller.signal):{state:'unavailable' as const};
    return checkGenerationComparisonObservation({archive,manifest,task,review:review.state==='reviewed'?{state:'reviewed',review:review.review}:{state:review.state},readAt:new Date().toISOString()});
  }
  async function offer(index:0|1,archive:GenerationArchive,manifest:GenerationMediaManifest,blob:Blob,reviewAvailable:boolean){
    const ticket=begin();if(!ticket)return;try{
      if(!jsonEqual(archive.scope,ticket.scope)||blob.size!==archive.bytes||blob.type!==archive.image.mime)throw new ApiError('INVALID_REQUEST');
      const other=slotsRef.current[index===0?1:0];if(other?.observation.archive.digest===archive.digest)throw new ApiError('INVALID_REQUEST');if(archive.bytes+(other?.blob?.size??0)>GENERATION_MEDIA_BYTES)throw new ApiError('INPUT_LIMIT');
      const observation=await observe(ticket,archive,manifest,reviewAvailable);if(!current(ticket))return;
      const url=URL.createObjectURL(blob),next:Slots=[...slotsRef.current];next[index]={observation,blob,url,online:true};retain(next);setNotice('已保留原图及本次原任务／审阅读取，可继续读取另一任务加入对照。费用属于原任务，不按图片重复相加。');
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function refresh(index:0|1){const original=slotsRef.current[index],ticket=begin();if(!ticket)return;try{
    if(!original)throw new ApiError('INVALID_REQUEST');const {archive,manifest}=original.observation,identity={tenantId:ticket.scope.tenantId,userId:ticket.scope.authorId};
    const page=await ticket.client.readGenerationCandidates(ticket.scope.projectId,archive.generationId,identity,ticket.controller.signal);if(!current(ticket))return;
    if(!page.manifest||page.manifest.digest!==manifest.digest||!page.candidates.some(value=>jsonEqual(value,archive)))throw new ApiError('BAD_RESPONSE');
    const other=slotsRef.current[index===0?1:0];if(archive.bytes+(other?.blob?.size??0)>GENERATION_MEDIA_BYTES)throw new ApiError('INPUT_LIMIT');
    const observation=await observe(ticket,archive,manifest,page.reviews!==undefined);if(!current(ticket))return;try{assertTaskSnapshotContinues(original.observation.task,observation.task);}catch{throw new ApiError('CONFLICT');}
    const blob=await ticket.client.readGenerationCandidateMedia(ticket.scope.projectId,archive,identity,ticket.controller.signal);if(!current(ticket)||slotsRef.current[index]!==original)return;
    const next:Slots=[...slotsRef.current];next[index]={observation,blob,url:URL.createObjectURL(blob),online:true};retain(next);setNotice('已按当前权限重读原候选及出片记录。此对照仍不作为挑选、审阅或采用基线。');
  }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}}
  async function restore(file:File){const ticket=begin();if(!ticket)return;try{
    if(slotsRef.current.some(Boolean))throw new ApiError('INVALID_REQUEST');const report=await readGenerationComparison(file);if(!current(ticket))return;if(!jsonEqual(report.scope,ticket.scope))throw new ApiError('INVALID_REQUEST');const next:Slots=[null,null];report.observations.forEach(({side,observation})=>{next[side==='A'?0:1]={observation,blob:null,url:null,online:false};});retain(next);setNotice('已读取完整历史出片记录；没有导入图片或写入权限，请明确在线重读各原候选。');
  }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}}
  async function download(){const ticket=begin();if(!ticket)return;try{const observations:GenerationComparisonReport['observations']=[];slotsRef.current.forEach((slot,index)=>{if(slot)observations.push({side:index===0?'A':'B',observation:slot.observation});});const report=await captureGenerationComparison(ticket.scope,observations);if(current(ticket))exportGenerationComparison(report);}catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}}
  const left=shown[0]?.observation,right=shown[1]?.observation,sameJob=!!left&&!!right&&left.archive.generationId===right.archive.generationId,sameContext=!!left&&!!right&&jsonEqual(left.archive.target,right.archive.target)&&jsonEqual(left.archive.shot,right.archive.shot)&&left.archive.contextDigest===right.archive.contextDigest;
  const pane=<section className="generation-comparison" aria-label="双候选对照与出片记录"><header><span>DAILIES / A : B</span><h3>把两次取舍放到同一张桌面</h3><p>从已读取的候选卡加入 A 或 B。对照保留原图片及出片记录，允许跨任务阅读；接受、挑选和正式采用仍分别操作。</p></header>
    {left&&right&&<p className="generation-comparison-context">{sameContext?'两侧属于同一镜头修订、目标及原上下文。':'两侧镜头修订、目标或原上下文不同，仅供对照，不能据此推定可替换。'}{sameJob?' 两侧来自同一原任务，预算与费用是一笔，不重复累计。':' 每侧保留各自原任务费用，不将预占当作实付。'}{left.archive.sha256===right.archive.sha256?' 两侧原图片字节摘要相同。':''}</p>}
    <div className="generation-comparison-pair">{([0,1] as const).map(index=>{const slot=shown[index],value=slot?.observation,review=value?.review.state==='reviewed'?value.review.review:null;return <article key={index}><header><strong>{index===0?'A':'B'}</strong><span>{slot?.online?'本次在线读取记录':'历史／未读取'}</span></header>{value?<><div className="generation-comparison-image">{slot?.url?<img src={slot.url} onError={()=>{if(slot&&slotsRef.current[index]===slot&&live.current.epoch===epoch&&live.current.active)setError('此对照原图未能显示，原归档与出片记录保留；请明确重读。');}} alt={'对照 '+(index===0?'A':'B')+' 的原候选'}/>:<p>历史记录不携带图片；请在线重读原图。</p>}</div><p>原候选 {value.archive.candidateId} · FRAME {value.archive.index+1}</p><p>原镜头 {value.archive.shot.id} / v{value.archive.shot.version} · {value.archive.specification==='matched'?'规格匹配':'规格不符'}</p><p>{value.archive.image.width} × {value.archive.image.height} · {value.archive.image.mime} · {value.archive.bytes.toLocaleString()} bytes</p><p>审阅：{review?reviewDecisionNames[review.command.decision]+' / r'+review.revision:value.review.state==='unavailable'?'读取时连接未提供审阅':'读取时尚无结论'}</p>{review&&<><p>{review.command.reasons.map(reason=>reviewReasonNames[reason]).join('、')||'无问题码'} · {review.command.issues.length} 处画面标记</p><p>{review.command.note||'没有附加说明'}</p><p>下一步：{reviewNextNames[review.command.nextAction]}（仅记录）</p><details><summary>问题位置与完整审阅</summary><pre>{JSON.stringify(review,null,2)}</pre></details></>}<p className="generation-sha">SHA {value.archive.sha256}</p><button type="button" disabled={disabled} onClick={()=>{void refresh(index);}}>按当前权限重读原图与记录</button><button type="button" disabled={disabled} onClick={()=>onReadGeneration(value.archive.generationId)}>读取此原任务到候选区</button><button type="button" disabled={disabled} onClick={()=>{if(operation.current)return;const next:Slots=[...slotsRef.current];next[index]=null;retain(next);}}>移出 {index===0?'A':'B'} 对照</button></>:<p className="generation-comparison-empty">在候选卡读取原图后，明确加入此侧。</p>}</article>;})}</div>
    {(left||right)&&<div className="generation-comparison-table"><table><caption>原任务出片记录 · 各列是独立读取的历史观察，并非同一事务快照</caption><thead><tr><th scope="col">记录</th><th scope="col">A</th><th scope="col">B</th></tr></thead><tbody>{([
      ['原生成任务',(value:GenerationComparisonObservation)=>value.archive.generationId],
      ['原提交／准备',(value:GenerationComparisonObservation)=>value.task.submitKey+' / '+value.archive.preparationId],
      ['原远端任务',(value:GenerationComparisonObservation)=>value.archive.remoteId],
      ['原连接／配置修订',(value:GenerationComparisonObservation)=>value.task.preparation.command.connection.connectionId+' / '+value.task.preparation.command.connection.configurationVersion],
      ['模式与原声明 seed',(value:GenerationComparisonObservation)=>value.archive.mode.id+' / '+value.archive.seed+'（不推定服务实际支持）'],
      ['原请求尺寸',(value:GenerationComparisonObservation)=>value.archive.expectedResolution.width+' × '+value.archive.expectedResolution.height],
      ['执行／归档',(value:GenerationComparisonObservation)=>(value.task.progress?.state??'尚无执行回执')+' / '+value.task.archive.archived+'/'+(value.task.archive.expected??'未固定')+(value.task.archive.complete?' 完整':' 未完整')],
      ['执行原因记录',(value:GenerationComparisonObservation)=>value.task.progress?.reason??'原记录未提供原因'],
      ['本地 worker 尝试（非生成次数）',(value:GenerationComparisonObservation)=>value.task.worker?value.task.worker.state+' / '+value.task.worker.attempts:'尚无 worker 记录'],
      ['预算与实际费用（原任务）',(value:GenerationComparisonObservation)=>value.task.budget.state==='not_recorded'?'未记录预算':value.task.budget.currency+' 预占 '+value.task.budget.reservedMicros+' 微单位 / '+(value.task.budget.state==='settled'?'已结算 '+value.task.budget.actualMicros+' 微单位':'实付尚未确认')],
      ['取消与迟到',(value:GenerationComparisonObservation)=>value.task.cancellation?.record?'已记录取消 / '+value.task.cancellation.state+' / '+value.task.cancellation.lateResult:'读取时没有取消记录'],
      ['归档／任务观察时间',(value:GenerationComparisonObservation)=>value.archive.archivedAt+' / '+value.task.observedAt],
      ['本地记录时间',(value:GenerationComparisonObservation)=>value.readAt]
    ] as const).map(([title,read])=><tr key={title}><th scope="row">{title}</th><td>{left?read(left):'—'}</td><td>{right?read(right):'—'}</td></tr>)}</tbody></table></div>}
    <div className="generation-comparison-actions"><button type="button" disabled={disabled||!shown.some(Boolean)} onClick={()=>{void download();}}>导出完整只读出片记录</button><label>读取历史对照／出片记录<input type="file" accept=".json,application/json" disabled={disabled||shown.some(Boolean)} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void restore(file);}}/></label></div>
    {(left||right)&&<details><summary>完整原归档、参数来源、任务与费用凭据</summary><pre>{JSON.stringify(shown.flatMap(slot=>slot?[slot.observation]:[]),null,2)}</pre></details>}<p>对照原图合计最多64MiB；文件仅含来源和观察，不携带图像、采用权限或待发命令。新挑选／采用须在候选区重新读取当前条件。</p>{busy&&<p role="status">正在读取原任务、审阅或完整原图…</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  </section>;
  return {pane,offer,busy,isBusy:()=>!!operation.current};
}
