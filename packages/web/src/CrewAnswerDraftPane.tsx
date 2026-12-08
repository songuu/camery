import {useEffect,useRef,useState} from 'react';
import type {CrewQuestion} from '@camery/ir/crew';
import {CREW_ANSWER_DRAFT_BYTES,CrewAnswerDraftError,readCrewAnswerDraft,exportCrewAnswerDraft,crewAnswerDraftMatch,type CrewAnswerDraftOwner,type CrewAnswerDraftFile,type CrewAnswerDraftMatch} from './crew-answer-draft.js';
import './crew-answer-draft.css';

interface Props{owner:CrewAnswerDraftOwner;question:CrewQuestion;draft:string;active:boolean;blocked:boolean;canEdit:boolean;onApply:(value:string,question:CrewQuestion,baseline:string)=>boolean}
const matchText:Record<CrewAnswerDraftMatch,string>={same_question:'文件属于当前原问题与摘要，只会替换本地未提交回答。',different_owner:'文件租户、项目或用户与当前工作区不同，不能载入。',different_question:'文件属于其他原任务或问题，不按题目文字猜关联。',question_changed:'原问题摘要已变化，不能把旧问题的回答载入新问题。',question_closed:'当前问题已回答或关闭，不恢复成待提交状态。',not_a_choice:'文件回答不在原问题的实际选项中，未按相近文字匹配。'};
function problemText(problem:unknown){return problem instanceof CrewAnswerDraftError&&problem.code==='INPUT_LIMIT'?'完整回答草稿文件超过 64 KiB，未读入或导出截断文字。':'草稿文件格式或原问题地址不完整，当前回答保持。';}
export function CrewAnswerDraftPane(props:Props){
  const key=JSON.stringify([props.owner.tenantId,props.owner.projectKey,props.owner.subjectId,props.question.taskId,props.question.questionId,props.question.questionDigest]),binding=useRef({key,serial:0});if(binding.current.key!==key)binding.current={key,serial:binding.current.serial+1};
  const owner=binding.current;return <DraftSession key={owner.serial} {...props} bindingCurrent={()=>binding.current===owner}/>;
}
function DraftSession(props:Props&{bindingCurrent:()=>boolean}){
  const [loaded,setLoaded]=useState<{file:CrewAnswerDraftFile;baseline:string;edit:number}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),latest=useRef(props),epoch=useRef(0),reading=useRef(false),edit=useRef({draft:props.draft,sequence:0});latest.current=props;if(edit.current.draft!==props.draft)edit.current={draft:props.draft,sequence:edit.current.sequence+1};
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{epoch.current++;reading.current=false;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  function save(){const actual=latest.current;if(!allowed()||reading.current)return;setError('');try{exportCrewAnswerDraft(actual.owner,actual.question,actual.draft);setNotice('原回答输入已交给浏览器保存为草稿，未冻结、提交或确认回答。');}catch(problem){setError(problemText(problem));}}
  async function readFile(file:File){
    if(!allowed()||reading.current)return;const actual=latest.current,baseline=actual.draft,sequence=edit.current.sequence,job=++epoch.current;reading.current=true;setBusy(true);setLoaded(null);setError('');setNotice('');
    const current=()=>allowed()&&epoch.current===job&&edit.current.sequence===sequence&&latest.current.draft===baseline;
    try{if(file.size>CREW_ANSWER_DRAFT_BYTES)throw new CrewAnswerDraftError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(!current())return;const value=readCrewAnswerDraft(bytes);if(current()){setLoaded({file:value,baseline,edit:sequence});setNotice('文件只进入预览，当前回答尚未被替换。');}}catch(problem){if(current())setError(problemText(problem));}finally{if(alive.current&&epoch.current===job){reading.current=false;setBusy(false);if(allowed()&&edit.current.sequence!==sequence)setNotice('读取文件期间当前回答已编辑，未采用旧载入结果；请明确重读文件。');}}
  }
  function apply(){
    const actual=latest.current;if(!allowed()||reading.current||!actual.canEdit||!loaded||loaded.edit!==edit.current.sequence||loaded.baseline!==actual.draft||crewAnswerDraftMatch(loaded.file,actual.owner,actual.question)!=='same_question')return;
    if(actual.onApply(loaded.file.value,actual.question,loaded.baseline)){setLoaded(null);setError('');setNotice('已替换本地回答草稿。仍须沿原“保存回答”操作明确提交，没有保存回执或任务恢复证明。');}else setError('当前问题、草稿或提交状态已变化，请重读文件后继续。');
  }
  const match=loaded?crewAnswerDraftMatch(loaded.file,props.owner,props.question):null,stale=loaded!==null&&(loaded.edit!==edit.current.sequence||loaded.baseline!==props.draft),disabled=!props.active||props.blocked||busy;
  return <section className="crew-answer-draft" aria-label="未提交回答的本地草稿"><header><p>QUESTION / LOCAL ANSWER DRAFT</p><h3>先留住回答，再明确提交。</h3></header><p>本地文件只保原问题地址、摘要及当前原始回答输入，不含凭据或已保存回答的回执。空回答、未完成文字和原选项值均按原样保存。</p><div className="crew-answer-draft-actions"><button type="button" disabled={disabled} onClick={save}>保存当前未提交回答草稿</button><label>读取本地回答草稿预览<input type="file" accept=".json,application/json" disabled={disabled} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void readFile(file);}}/></label>{busy&&<button type="button" onClick={cancel}>停止本次草稿载入</button>}</div>{error&&<p className="crew-answer-draft-warning" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {loaded&&match&&<article><h4>文件中的原回答</h4><dl><div><dt>保存时间</dt><dd>{loaded.file.savedAt}</dd></div><div><dt>原租户 / 项目 / 用户</dt><dd>{loaded.file.owner.tenantId} / {loaded.file.owner.projectKey} / {loaded.file.owner.subjectId}</dd></div><div><dt>原任务 / 问题</dt><dd>{loaded.file.question.taskId} / {loaded.file.question.questionId}</dd></div><div><dt>原 questionDigest</dt><dd><code>{loaded.file.question.questionDigest}</code></dd></div></dl><pre>{JSON.stringify(loaded.file.value)}</pre><p>{matchText[match]}</p>{stale&&<p className="crew-answer-draft-warning">预览后当前回答已编辑，请重读文件，避免覆盖后来输入。</p>}<div className="crew-answer-draft-actions"><button type="button" disabled={disabled||!props.canEdit||stale||match!=='same_question'} onClick={apply}>用文件原文字替换本地回答</button><button type="button" disabled={disabled} onClick={()=>{setLoaded(null);setNotice('已关闭文件预览，当前回答保持。');}}>关闭文件预览</button></div></article>}<p className="crew-answer-draft-boundary">最多 64 KiB · 载入不选择其他问题、不冻结命令或发送信号。已有冻结／未知命令仍须走原恢复入口；草稿文件不能替代该原命令。</p></section>;
}
