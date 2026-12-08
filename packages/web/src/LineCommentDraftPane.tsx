import {useEffect,useRef,useState} from 'react';
import {LINE_COMMENT_DRAFT_BYTES,LineCommentDraftError,readLineCommentDraft,exportLineCommentDraft,lineCommentDraftMatch,type LineCommentDraftOwner,type LineCommentDraftTarget,type LineCommentDraftSnapshot,type LineCommentDraftFile,type LineCommentDraftMatch} from './line-comment-draft.js';
import './line-comment-draft.css';

interface Props{owner:LineCommentDraftOwner;target:LineCommentDraftTarget;binding:object;sourceEpoch:number;snapshot:LineCommentDraftSnapshot;active:boolean;blocked:boolean;editable:boolean;onApply:(file:LineCommentDraftFile,baseline:LineCommentDraftSnapshot,binding:object,sourceEpoch:number)=>boolean}
const matchText:Record<LineCommentDraftMatch,string>={same_target:'原身份与精确台词／讨论读取窗口一致，只恢复本地输入。',different_owner:'文件租户、项目或用户不同，不能载入。',different_kind:'文件属于另一类评论操作，不能混用新讨论与已有讨论草稿。',different_target:'原台词、快照或讨论修订已变化，不能将旧输入改绑当前目标。'};
const editKey=(value:LineCommentDraftSnapshot)=>JSON.stringify(value);
function message(problem:unknown){return problem instanceof LineCommentDraftError&&problem.code==='INPUT_LIMIT'?'完整评论草稿超过 64 KiB，未读入或导出截断文字。':'草稿文件字段、原目标或完整协议不可读，当前输入保持。';}
export function LineCommentDraftPane(props:Props){
  const key=JSON.stringify([props.owner,props.target,props.sourceEpoch]),scope=useRef({key,binding:props.binding,serial:0});if(scope.current.key!==key||scope.current.binding!==props.binding)scope.current={key,binding:props.binding,serial:scope.current.serial+1};const owner=scope.current;
  return <DraftSession key={owner.serial} {...props} bindingCurrent={()=>scope.current===owner}/>;
}
function DraftSession(props:Props&{bindingCurrent:()=>boolean}){
  const [loaded,setLoaded]=useState<{file:LineCommentDraftFile;baseline:LineCommentDraftSnapshot;edit:number}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[raw,setRaw]=useState(false);
  const alive=useRef(true),latest=useRef(props),epoch=useRef(0),reading=useRef(false),edit=useRef({key:editKey(props.snapshot),sequence:0});latest.current=props;const key=editKey(props.snapshot);if(key!==edit.current.key)edit.current={key,sequence:edit.current.sequence+1};
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{epoch.current++;reading.current=false;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  function save(){const actual=latest.current;if(!allowed()||reading.current)return;setError('');try{exportLineCommentDraft(actual.owner,actual.target,actual.snapshot);setNotice('当前原始输入已交给浏览器保存为草稿，未创建评论、回复或状态事件。');}catch(problem){setError(message(problem));}}
  async function readFile(file:File){
    if(!allowed()||reading.current)return;const baseline=latest.current.snapshot,sequence=edit.current.sequence,job=++epoch.current;reading.current=true;setBusy(true);setLoaded(null);setRaw(false);setError('');setNotice('');
    const current=()=>allowed()&&epoch.current===job&&edit.current.sequence===sequence;
    try{if(file.size>LINE_COMMENT_DRAFT_BYTES)throw new LineCommentDraftError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(!current())return;const value=readLineCommentDraft(bytes);if(current()){setLoaded({file:value,baseline,edit:sequence});setNotice('文件只进入预览，选区、正文、回复和理由尚未替换。');}}catch(problem){if(current())setError(message(problem));}
    finally{if(alive.current&&epoch.current===job){reading.current=false;setBusy(false);if(allowed()&&edit.current.sequence!==sequence)setNotice('载入期间原输入已编辑，未采用旧结果，请明确重读。');}}
  }
  function apply(){const actual=latest.current;if(!allowed()||reading.current||!actual.editable||!loaded||loaded.edit!==edit.current.sequence||lineCommentDraftMatch(loaded.file,actual.owner,actual.target)!=='same_target')return;if(actual.onApply(loaded.file,loaded.baseline,actual.binding,actual.sourceEpoch)){setLoaded(null);setRaw(false);setError('');setNotice('已恢复本地未提交输入，仍须沿原操作检查正文、选区与版本并明确提交。');}else setError('当前目标、原输入或提交状态已变化，请重读原记录与草稿后继续。');}
  const disabled=!props.active||props.blocked||busy,match=loaded?lineCommentDraftMatch(loaded.file,props.owner,props.target):null,stale=loaded!==null&&loaded.edit!==edit.current.sequence;
  return <section className="line-comment-draft" aria-label={props.target.kind==='create'?'新讨论未提交草稿':'讨论回复与状态理由草稿'}><header><p>LINE NOTES / LOCAL DRAFT</p><h3>{props.target.kind==='create'?'把选区输入与评论一起留住。':'把未提交回复与状态理由留住。'}</h3></header><p>{props.target.kind==='create'?'保存原台词及快照地址、尚未完成的 start / end 输入和评论正文；选区是否有效仍由原创建操作判断。':'保存原讨论修订、原锚点、回复和状态理由；不会把文件恢复成已发送记录。'}</p>
    <div className="line-comment-draft-actions"><button type="button" disabled={disabled} onClick={save}>保存当前未提交草稿</button><label>读取本地评论草稿预览<input type="file" accept=".json,application/json" disabled={disabled} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void readFile(file);}}/></label>{busy&&<button type="button" onClick={cancel}>停止本次草稿载入</button>}</div>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {loaded&&match&&<article><h4>文件中的原评论草稿</h4><dl><div><dt>原保存时间</dt><dd>{loaded.file.savedAt}</dd></div><div><dt>原租户 / 项目 / 用户</dt><dd>{loaded.file.owner.tenantId} / {loaded.file.owner.projectKey} / {loaded.file.owner.subjectId}</dd></div><div><dt>原目标</dt><dd>{loaded.file.target.kind==='create'?`台词 ${loaded.file.target.lineId} / v${loaded.file.target.lineVersion} / 快照 ${loaded.file.target.snapshotRevision}`:`讨论 ${loaded.file.target.header.threadId} / 修订 ${loaded.file.target.header.revision}`}</dd></div></dl><p>{matchText[match]}</p>{stale&&<p>预览后输入已编辑，请重读文件，避免覆盖后来输入。</p>}<details onToggle={event=>setRaw(event.currentTarget.open)}><summary>完整原始输入 JSON（保空值与转义）</summary>{raw&&<pre>{JSON.stringify(loaded.file.snapshot,null,2)}</pre>}</details><div className="line-comment-draft-actions"><button type="button" disabled={disabled||!props.editable||stale||match!=='same_target'} onClick={apply}>用文件原输入替换本地草稿</button><button type="button" disabled={disabled} onClick={()=>{setLoaded(null);setRaw(false);setNotice('已关闭预览，当前输入保持。');}}>关闭文件预览</button></div></article>}
    <p className="line-comment-draft-boundary">最多 64 KiB · 空值和未完成输入按原样保留；已有冻结／未知命令仍走原恢复入口。载入不创建操作 ID、不发送或解决讨论、不改变台词和定稿锁。</p>
  </section>;
}
