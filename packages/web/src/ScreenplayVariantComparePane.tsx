import {useEffect,useRef,useState} from 'react';
import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {ApiError,type ApiClient} from './api.js';
import {readScreenplayVariantComparison,type ScreenplayVariantComparison} from './screenplay-variant-comparison.js';
import type {CandidateFieldSide} from './shared-candidate-field-diff.js';
import './screenplay-variant-compare.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;header:ScreenplayRecordsHeader;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onStale:()=>void}
function FieldValue({side}:{side:CandidateFieldSide}){return side.present?<pre>{JSON.stringify(side.value,null,2)}</pre>:<p>原稿中不存在这个路径。</p>;}
function RawDraft({value,label}:{value:unknown;label:string}){const [open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label}</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({CONFLICT:'原稿或读取窗口已变化，请重新读取原记录，再比较两稿。',BAD_RESPONSE:'两稿的来源、完整输出或原分集绑定不一致，未展示比较结果。',NOT_FOUND:'本次未读到所选原稿或实际已存人改稿，不改读其他候选。',INPUT_LIMIT:'完整原稿超过读取预算，没有展示截断差异。',HASH_FAILED:'完整值摘要暂不可用，没有展示未核实的比较结果。',UNAUTHENTICATED:'会话已不可用，请重新连接。',FORBIDDEN:'当前身份没有读取这份原稿的权限。'} as Record<string,string>)[code]??'暂时无法可靠读取两份原稿，请明确重试。';}
export function ScreenplayVariantComparePane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,header:props.header,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId||scope.current.header!==props.header)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,header:props.header,key:scope.current.key+1};
  return <CompareSession key={scope.current.key} {...props}/>;
}
function CompareSession(props:Props){
  const [value,setValue]=useState<ScreenplayVariantComparison|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[page,setPage]=useState(0);
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0);latest.current=props;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  const read=async()=>{
    const captured=latest.current;if(!captured.active||captured.blocked||busy||!captured.header.review)return;cancel();const ticket=epoch.current,abort=new AbortController();controller.current=abort;setBusy(true);setError('');setValue(null);setPage(0);
    const current=()=>alive.current&&epoch.current===ticket&&!abort.signal.aborted&&latest.current.header===captured.header&&latest.current.active&&!latest.current.blocked;
    try{const result=await readScreenplayVariantComparison(captured.client,captured.projectId,captured.expectedTenantId,captured.header,abort.signal,current);if(current())setValue(result);}
    catch(problem){if(current()){setError(message(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))latest.current.onFailure(problem);if(problem instanceof ApiError&&['CONFLICT','BAD_RESPONSE','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'].includes(problem.code))latest.current.onStale();}}
    finally{abort.abort();if(alive.current&&epoch.current===ticket){controller.current=null;setBusy(false);}}
  };
  const available=props.active&&!props.blocked&&!busy,changes=value?.fields.status==='complete'?value.fields.changes:null,start=page*10;
  return <section className="screenplay-variant-compare" aria-label="原候选稿与已存人改稿对照"><header><div><p>CANDIDATE / HUMAN REVISION</p><h3>人审时，具体改了什么。</h3></div><button type="button" disabled={!available||!props.header.review} onClick={()=>{void read();}}>明确读取两稿并展开差异</button></header>
    <p>左侧为原 candidate，右侧为同一候选的已存 reviewed；比较完整剧本草稿，包含四类声音、节拍、钩子、模块和连续性输入。数组按原位置对照，不推断移动、合并或逐字段采用权限。</p>
    {!props.header.review&&<p>当前原记录没有已存人审，两稿比较尚不可用。后续有人审记录时，请明确重读报告头。</p>}{busy&&<p role="status">正在读取双方完整原输出…</p>}{error&&<p className="screenplay-variant-compare-error" role="alert">{error}</p>}
    {value&&<><dl><div><dt>原候选 / 原分集</dt><dd>{value.candidate.candidateId} / {value.candidate.episode.id}</dd></div><div><dt>实际人审人 / 原时间</dt><dd>{value.reviewed.review!.actorId} / {value.reviewed.review!.at}</dd></div><div><dt>原候选估时 / 人改稿估时</dt><dd>{value.candidate.estimated.minMs}–{value.candidate.estimated.maxMs} ms / {value.reviewed.estimated.minMs}–{value.reviewed.estimated.maxMs} ms</dd></div><div><dt>原候选场／节拍／句 / 人改稿</dt><dd>{value.candidate.counts.scenes} / {value.candidate.counts.beats} / {value.candidate.counts.lines} → {value.reviewed.counts.scenes} / {value.reviewed.counts.beats} / {value.reviewed.counts.lines}</dd></div></dl><p>这些是原配置估时，不是实测时长。阅读不会覆盖审稿草稿、修改定稿、采用正文或推进四账交接。</p>
      {value.fields.status==='unavailable'&&<p className="screenplay-variant-compare-error">{value.fields.reason==='limit'?'两稿字段超过本地 20,000 个节点或 1,000 条差异预算，未展示不完整差异列表。':'两稿无法形成可靠的本地字段列表。'}双方完整原稿仍可在下方展开。</p>}
      {changes&&<><p role="status">完整草稿共有 {changes.length} 处字段差异；不包含派生估时、台词本、意见或豁免记录的字段比较。</p>{changes.length===0?<p>两份草稿字段相同；仍保留实际人审记录，字段相同不等于没有人审。</p>:<><ol start={start+1}>{changes.slice(start,start+10).map(change=><li key={change.path}><header><code>{change.path||'""（草稿根）'}</code><strong>{{add:'新增',remove:'删除',replace:'改写'}[change.kind]}</strong></header><div className="screenplay-variant-values"><section><h4>原候选稿 · candidate</h4><FieldValue side={change.before}/></section><section><h4>已存人改稿 · reviewed</h4><FieldValue side={change.after}/></section></div></li>)}</ol><nav aria-label="两稿字段差异分页"><button type="button" disabled={!available||page===0} onClick={()=>setPage(index=>Math.max(0,index-1))}>上一组字段</button><span>{start+1}–{Math.min(start+10,changes.length)} / {changes.length}</span><button type="button" disabled={!available||start+10>=changes.length} onClick={()=>setPage(index=>index+1)}>下一组字段</button></nav></>}</>}
      <details><summary>两稿原摘要与阅读窗口</summary><dl><div><dt>preparationDigest</dt><dd>{value.candidate.preparationDigest}</dd></div><div><dt>原 candidate outputDigest</dt><dd>{value.candidate.outputDigest}</dd></div><div><dt>原 reviewed outputDigest</dt><dd>{value.reviewed.outputDigest}</dd></div><div><dt>原 review digest</dt><dd>{value.reviewed.review!.digest}</dd></div><div><dt>candidate reportDigest</dt><dd>{value.candidate.reportDigest}</dd></div><div><dt>reviewed reportDigest</dt><dd>{value.reviewed.reportDigest}</dd></div></dl></details><RawDraft value={value.candidateDraft} label="完整原候选剧本草稿 JSON"/><RawDraft value={value.reviewedDraft} label="完整已存人改剧本草稿 JSON"/>
    </>}
  </section>;
}
