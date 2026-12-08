import {useEffect,useRef,useState} from 'react';
import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {SCREENPLAY_LOCAL_DRAFT_BYTES,ScreenplayLocalDraftError,readScreenplayLocalDraftFile,exportScreenplayLocalDraft,screenplayLocalDraftMatch,type ScreenplayLocalDraftFile,type ScreenplayLocalDraftOwner,type ScreenplayLocalDraftMatch} from './screenplay-local-draft.js';
import './screenplay-local-draft.css';

interface Props{owner:ScreenplayLocalDraftOwner;source:ScreenplayRecordsHeader;editorText:string;active:boolean;blocked:boolean;canApply:boolean;onApply:(file:ScreenplayLocalDraftFile,expectedText:string,expectedSource:ScreenplayRecordsHeader)=>boolean}
interface Imported{file:ScreenplayLocalDraftFile;source:ScreenplayRecordsHeader;editorText:string}
const matches:Record<ScreenplayLocalDraftMatch,string>={same_source:'文件指向本页已完整载入的同一原候选与上下文，可明确替换本地整稿。',different_owner:'文件记录的租户或用户不同，不能载入当前整稿。',different_project:'文件业务项目不同，不能载入当前整稿。',different_source:'文件候选、原分集或来源版本不同，请先在原记录页打开对应 candidate 并完整载入原稿。'};
function errorText(problem:unknown){return problem instanceof ScreenplayLocalDraftError&&problem.code==='INPUT_LIMIT'?'草稿文件超过本地文件预算，没有截断或覆盖当前整稿。':'草稿文件不是可读取的本地整稿文件，当前整稿保持。';}
export function ScreenplayLocalDraftPane(props:Props){
  const [imported,setImported]=useState<Imported|null>(null),[busy,setBusy]=useState(false),[expanded,setExpanded]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const latest=useRef(props),alive=useRef(true),epoch=useRef(0);latest.current=props;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked){epoch.current++;setBusy(false);}},[props.active,props.blocked]);
  const available=props.active&&!props.blocked&&!busy,match=imported?screenplayLocalDraftMatch(imported.file,props.owner,props.source):null;
  const previewCurrent=imported!==null&&imported.source===props.source&&imported.editorText===props.editorText;
  async function read(file:File){
    const original=latest.current;if(!original.active||original.blocked||busy)return;
    const job=++epoch.current;setBusy(true);setImported(null);setExpanded(false);setError('');setNotice('');
    const current=()=>alive.current&&epoch.current===job&&latest.current.active&&!latest.current.blocked;
    try{
      if(file.size>SCREENPLAY_LOCAL_DRAFT_BYTES)throw new ScreenplayLocalDraftError('INPUT_LIMIT');
      const bytes=new Uint8Array(await file.arrayBuffer());if(!current())return;
      if(latest.current.source!==original.source||latest.current.editorText!==original.editorText){setNotice('本页原稿或编辑内容已变化，未带入迟到的文件预览，请重新选择文件。');return;}
      const value=readScreenplayLocalDraftFile(bytes);if(!current())return;
      setImported({file:value,source:original.source,editorText:original.editorText});setNotice('本地文件已读入预览，当前整稿及原审阅理由保持。');
    }catch(problem){if(current())setError(errorText(problem));}
    finally{if(alive.current&&epoch.current===job)setBusy(false);}
  }
  function save(){
    const actual=latest.current;if(!actual.active||actual.blocked||busy)return;setError('');
    try{exportScreenplayLocalDraft(actual.owner,actual.source,actual.editorText);setNotice('已向浏览器发起本地整稿草稿下载，尚未保存为人审。');}
    catch(problem){setError(problem instanceof ScreenplayLocalDraftError?errorText(problem):'浏览器未能发起草稿下载，当前整稿保持。');}
  }
  function apply(){
    const actual=latest.current;
    if(!actual.active||actual.blocked||!actual.canApply||busy||!imported||actual.source!==imported.source||actual.editorText!==imported.editorText||screenplayLocalDraftMatch(imported.file,actual.owner,actual.source)!=='same_source')return;
    if(!actual.onApply(imported.file,imported.editorText,imported.source)){setError('原编辑窗口已变化，未替换当前整稿，请重新读取对应原记录。');return;}
    setImported(null);setExpanded(false);setError('');setNotice('已用文件中的原文本替换本地整稿；旧预览、问题目录及理由已清空，请明确重新预览。');
  }
  return <section className="screenplay-local-draft" aria-label="未冻结整稿本地草稿文件"><header><div><p>LOCAL / UNFINISHED SCREENPLAY</p><h3>把改到一半的整稿留下来。</h3></div><button type="button" disabled={!available} onClick={save}>保存当前整稿为本地草稿</button></header>
    <p>保留当前整稿的原始文本，尚未写完的 JSON 和空输入也可以保存。文件只含原候选地址与本地正文，不含预览结果、人审理由或冻结命令。</p>
    <label>选择本地整稿草稿预览<input type="file" accept=".json,application/json" disabled={!available} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void read(file);}}/></label><small>文件上限 {SCREENPLAY_LOCAL_DRAFT_BYTES.toLocaleString('zh-CN')} 字节 · 读取后先预览，明确载入才替换正文</small>
    {busy&&<p role="status">正在读取本地草稿…</p>}{error&&<p className="screenplay-local-draft-warning" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {imported&&match&&<section className="screenplay-local-draft-preview"><header><h4>文件里的原整稿</h4><button type="button" disabled={!available} onClick={()=>{setImported(null);setExpanded(false);setError('');setNotice('已关闭文件预览，当前整稿保持。');}}>关闭预览</button></header>
      <dl><div><dt>文件保存时间</dt><dd>{imported.file.savedAt}</dd></div><div><dt>文件记录的租户／用户／项目</dt><dd>{imported.file.owner.tenantId} / {imported.file.owner.subjectId} / {imported.file.owner.projectKey}</dd></div><div><dt>原候选 / 原分集</dt><dd>{imported.file.source.candidateId} / {imported.file.source.episode.id} · 第 {imported.file.source.episode.number} 集</dd></div><div><dt>原来源快照</dt><dd>r{imported.file.source.sourceSnapshotRevision}</dd></div><div><dt>原候选摘要</dt><dd>{imported.file.source.candidateDigest}</dd></div><div><dt>原准备 / 上下文摘要</dt><dd>{imported.file.source.preparationDigest} / {imported.file.source.contextDigest}</dd></div><div><dt>文件正文字符数</dt><dd>{imported.file.editorText.length.toLocaleString('zh-CN')} UTF-16 单元</dd></div></dl>
      <details onToggle={event=>setExpanded(event.currentTarget.open)}><summary>展开完整原始文本（可能尚未写完）</summary>{expanded&&<pre>{imported.file.editorText===''?'（原文本为空字符串）':imported.file.editorText}</pre>}</details><p>{matches[match]}</p>
      {!previewCurrent&&<p className="screenplay-local-draft-warning">本页整稿在预览后已变化。请重新选择文件，避免覆盖后续编辑。</p>}{!props.canApply&&<p>本页尚需重新读取原记录；可以保留或查看文件，当前不能载入整稿。</p>}
      <p>载入会替换当前本地正文，并清空旧预览、问题目录及其保留理由。随后仍需明确重新预览与审阅，不会自动提交。</p><button type="button" disabled={!available||!props.canApply||!previewCurrent||match!=='same_source'} onClick={apply}>明确用文件原文替换当前整稿</button>
    </section>}
  </section>;
}
