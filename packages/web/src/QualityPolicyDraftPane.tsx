import {useEffect,useId,useRef,useState} from 'react';
import {createQualityPolicyDraft,prepareQualityPolicyDraft,qualityPolicyDraftBlob,QualityPolicyDraftError,type QualityPolicyBase,type QualityPolicyDraft} from './quality-policy-draft.js';
import {QUALITY_POLICY_DRAFT_FILE_BYTES,QualityPolicyDraftFileError,qualityPolicyRawDraftBlob,readQualityPolicyDraftFile,qualityPolicyDraftFileMatch,type QualityPolicyDraftOwner,type QualityPolicyDraftFile} from './quality-policy-draft-file.js';
import './quality-policy-draft.css';

interface Props{owner:QualityPolicyDraftOwner;base:QualityPolicyBase;active:boolean;blocked:boolean;initial:QualityPolicyDraft|null;onRemember:(draft:QualityPolicyDraft)=>void}
interface Prepared{draft:QualityPolicyDraft;file:Blob;id:string;revision:number;cliches:number;enabledPatterns:number}
const baseKey=(base:QualityPolicyBase)=>JSON.stringify(base);
function problemText(problem:unknown):string{
  if(problem instanceof QualityPolicyDraftFileError)return problem.code==='FILE_LIMIT'?'完整原始草案文件超过 2 MiB + 4 KiB 上限，未保存或载入截断文字。':'本地草案格式或完整原配置来源不可读，当前编辑保持。';
  if(!(problem instanceof QualityPolicyDraftError))return '质量规则草案未能准备，原文字保留，请明确重试。';
  return ({INVALID_JSON:'JSON 尚未完整，原输入保留，请修正文法后重新准备。',INVALID_POLICY:`规则字段或唯一引用不完整：${problem.path}。须保留 13 类原反模式 ID，不能用重复项补足数量。`,INPUT_LIMIT:'完整输入或导出超过原规则 256 KiB 上限，没有生成截断文件。',BASE_UNAVAILABLE:'完整原规则与已读配置来源不一致或暂不可读，请刷新后明确重新开始。',REVISION_REQUIRED:'同一规则 ID 的内容已改变，请提升 revision 后准备新文件。'})[problem.code];
}
export function QualityPolicyDraftPane(props:Props){
  const [draft,setDraft]=useState<QualityPolicyDraft|null>(()=>props.initial),[prepared,setPrepared]=useState<Prepared|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[showSource,setShowSource]=useState(false);
  const [imported,setImported]=useState<{file:QualityPolicyDraftFile;baseline:QualityPolicyDraft|null}|null>(null),[showRaw,setShowRaw]=useState(false);
  const fieldId=useId(),key=baseKey(props.base),owner=useRef({props,draft,key});owner.current={props,draft,key};
  const alive=useRef(true),epoch=useRef(0),working=useRef(false);
  const allowed=()=>alive.current&&owner.current.props.active&&!owner.current.props.blocked&&!working.current;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;working.current=false;};},[]);
  useEffect(()=>{epoch.current++;working.current=false;setBusy(false);},[props.active,props.blocked,key]);
  function remember(value:QualityPolicyDraft){
    owner.current={...owner.current,draft:value};setDraft(value);setPrepared(null);setError('');setNotice('');owner.current.props.onRemember(value);
  }
  function begin(){
    if(!allowed())return null;const actual=owner.current,scope=JSON.stringify(actual.props.owner),job=++epoch.current;working.current=true;setBusy(true);setError('');setNotice('');
    const current=()=>alive.current&&epoch.current===job&&owner.current.props.active&&!owner.current.props.blocked&&owner.current.key===actual.key&&owner.current.draft===actual.draft&&JSON.stringify(owner.current.props.owner)===scope;
    return {actual,job,current};
  }
  function finish(job:number){if(alive.current&&epoch.current===job){working.current=false;setBusy(false);}}
  async function run(mode:'start'|'prepare'){
    if(mode==='prepare'&&!owner.current.draft)return;const ticket=begin();if(!ticket)return;const {actual,job,current}=ticket;setPrepared(null);
    try{
      if(mode==='start'){const value=await createQualityPolicyDraft(actual.props.base);if(current())remember(value);}
      else{const value=await prepareQualityPolicyDraft(actual.draft!);if(current()){setPrepared({draft:actual.draft!,file:qualityPolicyDraftBlob(value),id:value.id,revision:value.revision,cliches:value.cliches.length,enabledPatterns:value.antipatterns.filter(row=>row.enabled).length});setNotice('完整规则文件已准备，尚未部署、启动运行或产生审稿结果。');}}
    }catch(problem){if(current())setError(problemText(problem));}
    finally{finish(job);}
  }
  async function saveRaw(){
    if(!owner.current.draft)return;const ticket=begin();if(!ticket)return;
    try{const file=await qualityPolicyRawDraftBlob(ticket.actual.props.owner,ticket.actual.draft!);if(!ticket.current())return;const url=URL.createObjectURL(file);try{const link=document.createElement('a');link.href=url;link.download=`quality-policy-local-draft-${ticket.actual.draft!.base.policy.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}setNotice('原始编辑文字与原来源已交给浏览器保存为草案，未准备或部署规则。');}
    catch(problem){if(ticket.current())setError(problemText(problem));}finally{finish(ticket.job);}
  }
  async function readFile(file:File){
    const ticket=begin();if(!ticket)return;setImported(null);setShowRaw(false);
    try{if(file.size>QUALITY_POLICY_DRAFT_FILE_BYTES)throw new QualityPolicyDraftFileError('FILE_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(!ticket.current())return;const value=await readQualityPolicyDraftFile(bytes);if(ticket.current()){setImported({file:value,baseline:ticket.actual.draft});setNotice('文件只进入预览，原编辑及已准备文件保持。');}}
    catch(problem){if(ticket.current())setError(problemText(problem));}finally{finish(ticket.job);}
  }
  function applyFile(){
    const actual=owner.current;if(!allowed()||!imported||actual.draft!==imported.baseline||qualityPolicyDraftFileMatch(imported.file,actual.props.owner,actual.props.base)==='different_owner')return;
    remember({base:imported.file.base,text:imported.file.text});setImported(null);setShowRaw(false);setNotice('已恢复原始编辑文字与文件原来源，旧准备结果清除；仍须明确准备完整规则文件。');
  }
  function download(){
    if(!allowed()||!prepared||owner.current.draft!==prepared.draft)return;setError('');
    try{const url=URL.createObjectURL(prepared.file);try{const link=document.createElement('a');link.href=url;link.download=`quality-policy-${prepared.id}-${prepared.revision}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch{setError('完整规则文件导出未完成，当前草案保留，请明确重试。');}
  }
  const disabled=!props.active||props.blocked||busy,changedBase=!!draft&&baseKey(draft.base)!==key,match=imported?qualityPolicyDraftFileMatch(imported.file,props.owner,props.base):null;
  return <section className="quality-policy-draft" aria-label="原创质量规则本地草案"><header><p>QUALITY / RULE AUTHORING</p><h3>把审稿经验写进规则草案。</h3></header>
    <p>从已读部署规则开始编辑俗套分级、起名规则、阈值和 13 类反模式说明，准备后明确导出完整配置。草案保留原来源，不改变正在使用的审稿配置。</p>
    <details onToggle={event=>setShowSource(event.currentTarget.open)}><summary>已读完整部署规则 · {props.base.policy.id} / 修订 {props.base.policy.revision}</summary>{showSource&&<pre>{props.base.policy.configuration.json}</pre>}</details>
    <button type="button" disabled={disabled} onClick={()=>{void run('start');}}>{draft?'以当前规则重建草案（替换未保存文字）':'以当前规则开始本地草案'}</button>
    <div className="quality-policy-draft-actions">{draft&&<button type="button" disabled={disabled} onClick={()=>{void saveRaw();}}>保存原始编辑草案（允许未完成 JSON）</button>}<label>读取本地规则草案预览<input type="file" accept=".json,application/json" disabled={disabled} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void readFile(file);}}/></label>{busy&&<button type="button" onClick={()=>{epoch.current++;working.current=false;setBusy(false);setNotice('已停止接收本次本地处理结果，当前编辑保持。');}}>停止本次本地处理</button>}</div>
    {busy&&<p role="status">正在处理本地规则草案与原来源…</p>}{error&&<p className="quality-launch-warning" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {imported&&<section className="quality-policy-draft-preview" aria-label="原始质量规则草案文件预览"><h4>先看文件，再明确替换。</h4><dl><div><dt>原保存时间</dt><dd>{imported.file.savedAt}</dd></div><div><dt>原租户 / 项目 / 用户</dt><dd>{imported.file.owner.tenantId} / {imported.file.owner.projectKey} / {imported.file.owner.subjectId}</dd></div><div><dt>原规则 / 修订</dt><dd>{imported.file.base.policy.id} / {imported.file.base.policy.revision}</dd></div><div><dt>原规则与配置摘要</dt><dd><code>{imported.file.base.policy.configuration.digest}</code><br/><code>{imported.file.base.presetDigest}</code></dd></div><div><dt>原编辑文字长度</dt><dd>{imported.file.text.length} 个 UTF-16 单元{imported.file.text.length===0?'（原输入为空）':''}</dd></div></dl>
      <p>{match==='different_owner'?'文件租户、项目或用户不同，不能载入。':match==='different_base'?'文件来自旧的或不同的配置。载入仍保留文件原来源，作为旧来源上的提案，不自动改绑当前部署。':'文件原来源与当前已读配置一致，载入只替换本地草案。'}</p>{imported.baseline!==draft&&<p className="quality-launch-warning">预览后当前草案已编辑，请重读文件，避免覆盖后来输入。</p>}
      <details onToggle={event=>setShowRaw(event.currentTarget.open)}><summary>完整原编辑文字（JSON 字符串，保空白与转义）</summary>{showRaw&&<pre>{JSON.stringify(imported.file.text)}</pre>}</details><div className="quality-policy-draft-actions"><button type="button" disabled={disabled||match==='different_owner'||imported.baseline!==draft} onClick={applyFile}>用文件原文字与来源替换本地草案</button><button type="button" disabled={disabled} onClick={()=>{setImported(null);setShowRaw(false);setNotice('已关闭文件预览，当前草案保持。');}}>关闭文件预览</button></div>
    </section>}
    {draft&&<><dl><div><dt>草案原规则 / 修订</dt><dd>{draft.base.policy.id} / {draft.base.policy.revision}</dd></div><div><dt>原规则摘要</dt><dd><code>{draft.base.policy.configuration.digest}</code></dd></div><div><dt>原启动配置摘要</dt><dd><code>{draft.base.presetDigest}</code></dd></div></dl>
      {changedBase&&<p className="quality-launch-warning">部署配置已变化，原草案及来源保持。可继续准备旧来源上的提案；从新配置开始须明确重建。</p>}
      <label htmlFor={fieldId}>完整质量规则草案 JSON</label><textarea id={fieldId} rows={18} maxLength={262144} spellCheck={false} disabled={disabled} value={draft.text} onChange={event=>{if(allowed()&&owner.current.draft===draft)remember({...draft,text:event.target.value});}}/>
      <p>cliches 保留三级提示语及 exact / ascii_insensitive 匹配方式；naming 配置完整名、姓、单字符黑名单及复姓前缀。antipatterns 保留原 13 个唯一 ID，可调整 enabled、识别说明、建议和严重程度。thresholds 与 scoring 沿原规则字段。</p>
      <p>同 ID 内容变化须提升 revision；source 保持 camery-original，guidanceStatus 保持 unvalidated。配置没有证明创作效果，字面分级计分也不是作品整体质量评分。</p>
      <div className="quality-policy-draft-actions"><button type="button" disabled={disabled} onClick={()=>{void run('prepare');}}>准备完整规则文件</button>{prepared?.draft===draft&&<button type="button" disabled={disabled} onClick={download}>导出这份规则草案 JSON</button>}</div>
      {prepared?.draft===draft&&<p role="status">已准备 {prepared.id} / 修订 {prepared.revision}，{prepared.cliches} 条俗套规则，13 类反模式中启用 {prepared.enabledPatterns} 类。尚未部署或进行审稿。</p>}
    </>}
    <p className="quality-policy-draft-boundary">未完成文字保留在当前工作区会话，也可手动保存为最多 2 MiB + 4 KiB 的本地草案。草案文件不用于部署，载入先预览再明确替换；完整规则仍须另行准备并导出，沿原 256 KiB 上限。不会自动部署或改写原启动命令、第二周期规则、历史问题及人审理由。</p>
  </section>;
}
