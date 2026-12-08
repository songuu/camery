import {useEffect,useId,useRef,useState} from 'react';
import {createCompliancePolicyDraft,prepareCompliancePolicyDraft,compliancePolicyDraftBlob,CompliancePolicyDraftError,type CompliancePolicyBase,type CompliancePolicyDraft} from './compliance-policy-draft.js';
import {COMPLIANCE_POLICY_DRAFT_FILE_BYTES,CompliancePolicyDraftFileError,compliancePolicyRawDraftBlob,readCompliancePolicyDraftFile,compliancePolicyDraftFileMatch,type CompliancePolicyDraftOwner,type CompliancePolicyDraftFile} from './compliance-policy-draft-file.js';
import './compliance-policy-draft.css';

interface Props{owner:CompliancePolicyDraftOwner;base:CompliancePolicyBase;active:boolean;blocked:boolean;initial:CompliancePolicyDraft|null;onRemember:(draft:CompliancePolicyDraft)=>void}
function problemText(problem:unknown):string{
  if(problem instanceof CompliancePolicyDraftFileError)return problem.code==='FILE_LIMIT'?'完整草案文件超过 2 MiB + 4 KiB 上限，没有读入或保存截断文字。':'草案文件格式或原来源不符合本地草案协议，当前编辑保持。';
  if(!(problem instanceof CompliancePolicyDraftError))return '规则草案未能准备为完整配置文件，原文字保留，请明确重试。';
  return ({INVALID_JSON:'JSON 尚未完整，请保留原输入并修正文法。',INVALID_POLICY:`规则字段或类别／规则引用不完整：${problem.path}。请修正，不会删掉原输入。`,INPUT_LIMIT:'原输入或完整导出超过规则文件 256 KiB 上限，没有生成截断文件。',BASE_UNAVAILABLE:'原配置无法形成可靠的草案来源，请刷新配置后明确重新开始。',REVISION_REQUIRED:'同一规则 ID 的内容已改变，请把 revision 提升到原修订之后，再准备新配置文件。'})[problem.code];
}
export function CompliancePolicyDraftPane(props:Props){
  const [draft,setDraft]=useState<CompliancePolicyDraft|null>(()=>props.initial),[prepared,setPrepared]=useState<{draft:CompliancePolicyDraft;id:string;revision:number;categories:number;rules:number;file:Blob}|null>(null),[error,setError]=useState('');
  const [imported,setImported]=useState<{file:CompliancePolicyDraftFile;baseline:CompliancePolicyDraft|null}|null>(null),[fileBusy,setFileBusy]=useState(false),[notice,setNotice]=useState('');
  const fieldId=useId(),owner=useRef({props,draft});owner.current={props,draft};
  const alive=useRef(true),fileEpoch=useRef(0),readingFile=useRef(false);
  const allowed=()=>alive.current&&owner.current.props.active&&!owner.current.props.blocked&&!readingFile.current;
  const stopFile=()=>{fileEpoch.current++;readingFile.current=false;if(alive.current)setFileBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;fileEpoch.current++;readingFile.current=false;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)stopFile();},[props.active,props.blocked]);
  const remember=(value:CompliancePolicyDraft)=>{owner.current={props:owner.current.props,draft:value};setDraft(value);setPrepared(null);setError('');setNotice('');owner.current.props.onRemember(value);};
  const changedBase=!!draft&&(draft.base.presetDigest!==props.base.presetDigest||draft.base.policy.digest!==props.base.policy.digest||draft.base.policy.json!==props.base.policy.json);
  function start(){if(!allowed())return;try{remember(createCompliancePolicyDraft(owner.current.props.base));}catch(problem){setError(problemText(problem));}}
  function prepare(){
    const actual=owner.current;if(!allowed()||!actual.draft)return;
    setPrepared(null);setError('');try{const value=prepareCompliancePolicyDraft(actual.draft),file=compliancePolicyDraftBlob(value);if(owner.current.draft!==actual.draft)return;setPrepared({draft:actual.draft,id:value.id,revision:value.revision,categories:value.categories.length,rules:value.rules.length,file});}catch(problem){setError(problemText(problem));}
  }
  function download(){
    if(!allowed()||!prepared||owner.current.draft!==prepared.draft)return;
    try{const url=URL.createObjectURL(prepared.file);try{const link=document.createElement('a');link.href=url;link.download=`compliance-policy-${prepared.id}-${prepared.revision}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch{setError('完整规则文件导出未完成，原草案保留，请明确重试。');}
  }
  function saveRawDraft(){
    const actual=owner.current;if(!allowed()||!actual.draft)return;setError('');
    try{const url=URL.createObjectURL(compliancePolicyRawDraftBlob(actual.props.owner,actual.draft));try{const link=document.createElement('a');link.href=url;link.download=`compliance-policy-local-draft-${actual.draft.base.policy.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}setNotice('原始编辑文字和原配置来源已交给浏览器保存为本地草案文件，未准备或部署规则。');}catch(problem){setError(problemText(problem));}
  }
  async function readFile(file:File){
    if(!allowed())return;const actual=owner.current,job=++fileEpoch.current;readingFile.current=true;setFileBusy(true);setImported(null);setError('');setNotice('');
    const current=()=>alive.current&&fileEpoch.current===job&&owner.current.props.active&&!owner.current.props.blocked&&owner.current.draft===actual.draft&&owner.current.props.owner.tenantId===actual.props.owner.tenantId&&owner.current.props.owner.projectKey===actual.props.owner.projectKey&&owner.current.props.owner.subjectId===actual.props.owner.subjectId;
    try{if(file.size>COMPLIANCE_POLICY_DRAFT_FILE_BYTES)throw new CompliancePolicyDraftFileError('FILE_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(!current())return;const value=readCompliancePolicyDraftFile(bytes);if(!current())return;setImported({file:value,baseline:actual.draft});setNotice('文件只进入预览，尚未替换本地编辑稿，也没有准备配置文件。');}
    catch(problem){if(current())setError(problemText(problem));}finally{if(alive.current&&fileEpoch.current===job){readingFile.current=false;setFileBusy(false);}}
  }
  function applyFile(){
    const actual=owner.current;if(!allowed()||!imported||actual.draft!==imported.baseline||compliancePolicyDraftFileMatch(imported.file,actual.props.owner,actual.props.base)==='different_owner')return;
    remember({base:imported.file.base,text:imported.file.text});setImported(null);setNotice('已用文件中的原文字和原来源替换本地草案；没有恢复旧准备结果，仍需明确准备配置文件。');
  }
  const disabled=!props.active||props.blocked||fileBusy,match=imported?compliancePolicyDraftFileMatch(imported.file,props.owner,props.base):null;
  return <section className="compliance-policy-draft" aria-label="本地合规规则配置草案"><header><p>POLICY / LOCAL AUTHORING</p><h3>把新规则写成一份配置草案。</h3></header><p>以已读配置为起点编辑完整规则 JSON，准备后导出供后续部署。这里仅编辑本地草案；当前运行、模型配置和已冻结命令仍沿原指纹。</p><button type="button" disabled={disabled} onClick={start}>{draft?'以当前配置重建草案（替换未保存文字）':'以当前配置开始本地草案'}</button><div className="compliance-policy-draft-actions">{draft&&<button type="button" disabled={disabled} onClick={saveRawDraft}>保存原始编辑草案（允许未完成 JSON）</button>}<label>读取本地草案预览<input type="file" accept=".json,application/json" disabled={disabled} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void readFile(file);}}/></label>{fileBusy&&<button type="button" onClick={()=>{stopFile();setNotice('已停止接收这次载入结果，当前编辑稿保持。');}}>停止本次草案载入</button>}</div>{fileBusy&&<p role="status">正在读取完整本地草案文件…</p>}{notice&&<p role="status">{notice}</p>}{imported&&<section className="compliance-policy-draft-preview" aria-label="本地规则草案文件预览"><h4>先看文件，再明确替换。</h4><dl><div><dt>文件保存时间</dt><dd>{imported.file.savedAt}</dd></div><div><dt>文件租户 / 项目 / 用户</dt><dd>{imported.file.owner.tenantId} / {imported.file.owner.projectKey} / {imported.file.owner.subjectId}</dd></div><div><dt>原策略 / 修订</dt><dd>{imported.file.base.policy.id} / {imported.file.base.policy.revision}</dd></div><div><dt>原 preset / policy 摘要</dt><dd><code>{imported.file.base.presetDigest}</code><br/><code>{imported.file.base.policy.digest}</code></dd></div><div><dt>原编辑文字长度</dt><dd>{imported.file.text.length} 个 UTF-16 单元{imported.file.text.length===0?'（原输入为空）':''}</dd></div></dl><p>{match==='different_owner'?'文件租户、项目或用户与当前工作区不同，不能载入。':match==='different_base'?'文件来自不同的配置来源。载入将保留文件原来源，不改绑到当前部署；后续仍需明确准备。':'文件原配置来源与本页已读配置相同；载入仍只恢复编辑文字。'}</p>{imported.baseline!==draft&&<p className="compliance-launch-warning">当前编辑稿在预览后已变化，请重读文件，避免覆盖后来输入。</p>}<details><summary>完整原编辑文字（JSON 字符串，保空白与转义）</summary><pre>{JSON.stringify(imported.file.text)}</pre></details><div className="compliance-policy-draft-actions"><button type="button" disabled={disabled||match==='different_owner'||imported.baseline!==draft} onClick={applyFile}>用文件原文字与来源替换当前草案</button><button type="button" disabled={disabled} onClick={()=>{setImported(null);setNotice('已关闭文件预览，当前编辑稿保持。');}}>关闭文件预览</button></div></section>}{error&&<p className="compliance-launch-warning" role="alert">{error}</p>}
    {draft&&<><dl><div><dt>草案原来源</dt><dd>{draft.base.policy.id} / 修订 {draft.base.policy.revision}</dd></div><div><dt>原规则摘要</dt><dd><code>{draft.base.policy.digest}</code></dd></div><div><dt>原 preset 摘要</dt><dd><code>{draft.base.presetDigest}</code></dd></div></dl>{changedBase&&<p className="compliance-launch-warning">当前部署配置已变化，原草案及其来源仍保留。可继续导出旧来源上的提案；如需从新配置开始，请明确重建，旧文字将被替换。</p>}
      <label htmlFor={fieldId}>完整规则草案 JSON</label><textarea id={fieldId} rows={16} spellCheck={false} value={draft.text} maxLength={262144} disabled={disabled} onChange={event=>{if(allowed()&&owner.current.draft===draft)remember({...draft,text:event.target.value});}}/>
      <p>可修改 categories 与 rules，原配置字段完整保留。规则使用 literal 字面匹配，mode 为 exact 或 ascii_insensitive；fields 指定适用原字段，references 记录依据定位。修改同 ID 内容时须提升 revision，authority 保持 unverified_configuration。</p><div className="compliance-policy-draft-actions"><button type="button" disabled={disabled} onClick={prepare}>准备完整配置文件</button>{prepared?.draft===draft&&<button type="button" disabled={disabled} onClick={download}>导出这份规则草案 JSON</button>}</div>
      {prepared?.draft===draft&&<p role="status">已准备规则 {prepared.id} / 修订 {prepared.revision}，含 {prepared.categories} 个类别与 {prepared.rules} 条字面规则。尚未部署或扫描，没有作法律签核。</p>}
    </>}<p className="compliance-policy-draft-boundary">草案在当前工作区会话内保留，也可手动保存为本地草案文件，包含原始文字与原来源，允许 JSON 未完成。草案文件不是可部署配置，载入先预览再明确替换；准备好的规则文件须另行导出。不会自动写入服务配置、创建预审或改写原命令。</p></section>;
}
