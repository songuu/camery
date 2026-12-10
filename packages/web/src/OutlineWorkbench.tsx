import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import type {GenreId,OutlineOutput} from '@camery/script/outline';
import {captureRuleThresholds} from '@camery/script/outline';
import {OutlineBriefWriteSchema} from '@camery/script/outline/http';
import type {OutlineCapabilities,OutlineBriefView,OutlineBriefWrite,OutlineBriefList,OutlineRunList,OutlineSourceList,OutlineSourceSelection,OutlineRunView,OutlineStatus,OutlineConfirm} from '@camery/script/outline/http';
import {OutlineEditor} from './OutlineEditor.js';
import {inspectOutlineDraft,outlineDecision,outlineRequiredIssues} from './outline-review-state.js';
import {outlineEditorPathKey,outlineIssueLocation,outlineIssueLocations,type OutlineIssueFocus,type OutlineIssueLocation} from './outline-issue-location.js';
import './outline-styles.css';
import './outline-location.css';
import {outlineRecordReturnMatches,type OutlineRecordNavigation} from './outline-record-navigation.js';
import {OutlineFieldComparePane} from './OutlineFieldComparePane.js';
import {outlineFieldLocation} from './outline-field-comparison.js';
import {OutlineRecordExportPane} from './OutlineRecordExportPane.js';
import type {OutlineExportScope} from './outline-record-export.js';
import {OutlineEmotionCurvePane} from './OutlineEmotionCurvePane.js';
import {OutlineAblationEvidencePane} from './OutlineAblationEvidencePane.js';
import {OutlineSeasonEnginePane} from './OutlineSeasonEnginePane.js';
import {OutlineDraftFilePane} from './OutlineDraftFilePane.js';
import {outlineDraftFileMatch,outlineDraftFileSnapshot,type OutlineDraftFile,type OutlineDraftFileOwner,type OutlineDraftSnapshot,type OutlineEditableDraft} from './outline-draft-file.js';
import {useDraftHistory} from './draft-history.js';
import './outline-review-history.css';
export type OutlineBriefFields=Omit<OutlineBriefWrite,'briefId'|'expectedRevision'>;
export interface OutlineWorkbenchProps{
  draftOwner?:OutlineDraftFileOwner;
  active?:boolean;
  exportScope?:OutlineExportScope;
  recordFocus?:OutlineRecordNavigation|null;
  formal?:ReactNode;
  capabilities:OutlineCapabilities|null;briefs:OutlineBriefList|null;runs:OutlineRunList|null;sources:OutlineSourceList|null;kind:'development'|'bible';selection:OutlineSourceSelection|null;
  savedBrief:OutlineBriefView|null;composeVersion:number;detail:OutlineRunView|null;status:OutlineStatus|null;canEdit:boolean;canReview:boolean;busy:string|null;error:string|null;message:string|null;pendingStart:string|null;
  onKind:(kind:'development'|'bible')=>void;onSource:(source:OutlineSourceSelection)=>void;onSave:(fields:OutlineBriefFields)=>void;onStart:()=>void;onNew:()=>void;onOpenBrief:(id:string)=>void;onOpenRun:(id:string)=>void;onMoreBriefs:()=>void;onMoreRuns:()=>void;onMoreSources:()=>void;onRefresh:()=>void;onConfirm:(decision:OutlineConfirm)=>void;onReject:(reason:string)=>void;
}
const genres:Record<GenreId,string>={'rebirth-revenge':'重生复仇','sweet-romance':'甜宠爱情',suspense:'悬疑'};
const states:Record<OutlineStatus['state'],string>={not_dispatched:'尚未投递',queued:'已排队',running:'正在生成',waiting:'等待继续',reconciling:'等待结果对账',blocked:'执行已暂停',failed:'执行失败',cancelled:'已取消',awaiting_review:'等待你的审阅',reviewed:'人审已保存',rejected:'已拒绝',stale:'来源已变化'};
function formatOutlineTime(iso:string){
  const date=new Date(iso);
  if(Number.isNaN(date.getTime()))return iso;
  const pad=(n:number)=>String(n).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function TextField({label,value,onChange,max=2000,disabled=false,placeholder,rows=3,showCount=false}:{label:string;value:string;onChange:(value:string)=>void;max?:number;disabled?:boolean;placeholder?:string;rows?:number;showCount?:boolean}){const id=useId();return <label className="outline-field" htmlFor={id}><span id={`${id}-label`}>{label}</span><textarea id={id} aria-labelledby={`${id}-label`} value={value} onChange={event=>onChange(event.target.value)} maxLength={max} rows={rows} placeholder={placeholder} disabled={disabled}/>{showCount&&<small className="outline-char-count">{value.length.toLocaleString()} / {max.toLocaleString()} 字</small>}</label>;}
function Library({title,children,more,onMore}:{title:string;children:ReactNode;more?:boolean;onMore:()=>void}){return <section className="outline-library-section"><h3>{title}</h3>{children}{more&&<button type="button" onClick={onMore}>加载更多{title}</button>}</section>;}
function briefFields(saved:OutlineBriefView|null):OutlineBriefFields{const b=saved?.brief;return {notes:b?.notes??'',episodeCount:b?.episodeCount??10,targetSeconds:b?.targetSeconds??90,paidEpisodeNumbers:b?.paidEpisodeNumbers??[],mainGenre:b?.mainGenre??'rebirth-revenge',auxiliaryGenres:b?.auxiliaryGenres??[],...(b?{thresholds:b.thresholds}:{})};}
function Composer({p}:{p:OutlineWorkbenchProps}){
  const [fields,setFields]=useState(()=>briefFields(p.savedBrief));const [saved,setSaved]=useState(false);const [open,setOpen]=useState(()=>!p.detail);const disabled=!p.canEdit||!!p.busy;const dirty=JSON.stringify(fields)!==JSON.stringify(briefFields(p.savedBrief));
  const valid=OutlineBriefWriteSchema.safeParse({...fields,briefId:p.savedBrief?.brief.briefId??'new',expectedRevision:p.savedBrief?.brief.revision??0}).success;
  const startBlockedReason=!p.capabilities?.canStart?'本项目尚未配置可用的文本生成。':!fields.notes.trim()?'请先填写「创作要求」，保存简报后再开始生成。':!p.savedBrief||dirty?'请先点击「保存简报」，再点击「明确开始生成大纲」。':!p.selection?'请先在左侧「已审阅来源」中选择一份来源。':null;
  const body=<>
    <p>选定已审阅的故事来源，明确这一季要讲什么。</p>
    {p.savedBrief&&<p className="outline-audit">简报 {p.savedBrief.brief.briefId} · 修订 {p.savedBrief.brief.revision} · 保存者 {p.savedBrief.actorId}</p>}
    <TextField label="创作要求（必填）" value={fields.notes} onChange={notes=>setFields({...fields,notes})} disabled={disabled} rows={5} showCount placeholder="例如：围绕女主归来复仇与豪门反转主线，强化第 1 集开场钩子、前 3 集冲突升级与付费卡点悬念…"/>
    <div className="outline-grid">{(['episodeCount','targetSeconds'] as const).map(field=><label className="outline-field" key={field}><span>{field==='episodeCount'?'集数':'每集时长（秒）'}</span><input type="number" min={1} max={field==='episodeCount'?100:3600} value={Number.isFinite(fields[field])?fields[field]:''} disabled={disabled} onChange={event=>setFields({...fields,[field]:event.target.valueAsNumber})}/></label>)}</div>
    <label className="outline-field"><span>主要题材</span><select aria-label="主要题材" value={fields.mainGenre} disabled={disabled} onChange={event=>setFields({...fields,mainGenre:event.target.value as GenreId,auxiliaryGenres:fields.auxiliaryGenres.filter(g=>g!==event.target.value)})}>{Object.entries(genres).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <fieldset className="outline-references" disabled={disabled}><legend>辅助题材</legend>{Object.entries(genres).filter(([id])=>id!==fields.mainGenre).map(([id,name])=><label key={id}><input type="checkbox" checked={fields.auxiliaryGenres.includes(id as GenreId)} onChange={event=>setFields({...fields,auxiliaryGenres:event.target.checked?[...fields.auxiliaryGenres,id as GenreId]:fields.auxiliaryGenres.filter(g=>g!==id)})}/>{name}</label>)}</fieldset>
    <fieldset className="outline-references" disabled={disabled}><legend>付费卡点</legend>{Array.from({length:Math.min(100,Math.max(0,Number.isFinite(fields.episodeCount)?fields.episodeCount:0))},(_,i)=>i+1).map(number=><label key={number}><input type="checkbox" checked={fields.paidEpisodeNumbers.includes(number)} onChange={event=>setFields({...fields,paidEpisodeNumbers:event.target.checked?[...fields.paidEpisodeNumbers,number].sort((a,b)=>a-b):fields.paidEpisodeNumbers.filter(n=>n!==number)})}/>第{number}集</label>)}{fields.paidEpisodeNumbers.filter(n=>n>(Number.isFinite(fields.episodeCount)?fields.episodeCount:0)).map(n=><button key={n} type="button" onClick={()=>setFields({...fields,paidEpisodeNumbers:fields.paidEpisodeNumbers.filter(value=>value!==n)})}>移除超出集数的卡点 {n}</button>)}</fieldset>
    <details><summary>剧作规则阈值</summary><p className="outline-hint">这些是创作检查阈值，可随简报保存；不代表观众实测。</p>{Object.entries(fields.thresholds??captureRuleThresholds()).map(([key,value])=><label className="outline-field" key={key}><span>{{repeatedCliffhangerWindow:'重复卡点连续集数',lowEmotionWindow:'低情绪连续集数',lowEmotionBelow:'低情绪阈值',openingHookBySecond:'开场钩子最迟秒数',stakesBySecond:'赌注最迟秒数'}[key]}</span><input type="number" disabled={disabled} value={Number.isFinite(value)?value:''} step={key==='lowEmotionBelow'?'any':1} min={key.endsWith('Window')?2:key==='lowEmotionBelow'?0:1} max={key==='lowEmotionBelow'?10:key==='openingHookBySecond'?60:key==='stakesBySecond'?120:100} onChange={event=>setFields({...fields,thresholds:{...(fields.thresholds??captureRuleThresholds()),[key]:event.target.valueAsNumber}})}/></label>)}</details>
    <div className="outline-actions"><button type="button" className="button" disabled={disabled||!valid} onClick={()=>{setSaved(true);p.onSave(fields);}}>保存简报</button><button type="button" className="button primary" disabled={disabled||(!p.pendingStart&&(!p.savedBrief||dirty||!p.selection||!p.capabilities?.canStart))} onClick={p.onStart}>{p.pendingStart?'重试上次开始':'明确开始生成大纲'}</button></div>
    {saved&&!valid&&<p role="alert">请核对必填项、集数和时长。</p>}{dirty&&p.savedBrief&&<p className="outline-hint">简报有未保存修改。保存后再开始生成。</p>}
    {!p.pendingStart&&startBlockedReason&&<p className="outline-step-hint">{startBlockedReason}</p>}
    {p.pendingStart&&<p className="outline-warning">上次开始尚未确认，重试将核对原运行 {p.pendingStart}，沿用原请求。</p>}
    <p className="outline-hint">保存简报和刷新记录不调用模型。{!p.capabilities?.canStart?'本项目尚未配置可用的文本生成。':'每次明确开始会占用一份项目预算。'}</p>
    {p.capabilities?.budget&&<p className="outline-budget">{p.capabilities.modelLabel} · 预算预留 {p.capabilities.budget.tokens} tokens / {p.capabilities.budget.costMicros} {p.capabilities.budget.currency} 微单位</p>}
  </>;
  if(p.detail&&!open){
    return <section className="outline-composer outline-composer-collapsed"><div className="outline-composer-bar"><div><span className="outline-kicker">01 / CREATIVE BRIEF</span><strong className="outline-composer-summary">创作简报 · {fields.episodeCount} 集 × {fields.targetSeconds} 秒 · {genres[fields.mainGenre]}</strong></div><button type="button" onClick={()=>setOpen(true)}>展开编辑简报</button></div></section>;
  }
  return <section className="outline-composer"><div className="outline-composer-bar"><div><span className="outline-kicker">01 / CREATIVE BRIEF</span><h2>创作简报</h2></div>{p.detail&&<button type="button" onClick={()=>setOpen(false)}>收起简报</button>}</div>{body}</section>;
}
function SourceMaterial({source}:{source:OutlineRunView['source']}){
  const [page,setPage]=useState(0);const rows: {path:string;text:string}[]=[];
  function visit(value:unknown,path:string){if(value!==null&&typeof value==='object'){for(const [key,item] of Object.entries(value))visit(item,`${path}/${key}`);}else rows.push({path,text:String(value)});}
  visit(source.material,'');const total=Math.max(1,Math.ceil(rows.length/20)),current=Math.min(page,total-1);
  return <details className="outline-source-material"><summary>固定来源材料 · {source.descriptor.kind==='development'?'原创开发':'StoryBible'}</summary><p className="outline-hint">运行开始时冻结的已审阅材料，后续来源变化不会改写这份记录。</p><dl>{rows.slice(current*20,current*20+20).map(row=><div key={row.path}><dt>{row.path}</dt><dd>{row.text}</dd></div>)}</dl><nav className="outline-pagination" aria-label="来源材料分页"><button type="button" disabled={!current} onClick={()=>setPage(current-1)}>上一页</button><span>{current+1} / {total}</span><button type="button" disabled={current+1===total} onClick={()=>setPage(current+1)}>下一页</button></nav></details>;
}
type ReviewDraft=OutlineEditableDraft;
function IssueLocations({locations,disabled,onLocate}:{locations:readonly OutlineIssueLocation[];disabled:boolean;onLocate:(location:OutlineIssueLocation)=>void}){return <div className="outline-issue-locations">{locations.map(location=><button type="button" disabled={disabled} key={outlineEditorPathKey(location.tokens)} onClick={()=>onLocate(location)}>定位：{location.label}</button>)}{locations.length===0&&<p className="outline-hint">此原路径尚未对应具体编辑项，请保留原问题核对，不猜测另一条目。</p>}</div>;}
function Review({view,p,drafts}:{view:OutlineRunView;p:OutlineWorkbenchProps;drafts:Map<string,ReviewDraft>}){
  const base=view.review?.status==='reviewed'?view.review.output:view.candidate!.output;
  const recordFocus=p.recordFocus&&outlineRecordReturnMatches(p.recordFocus.reference,view)?p.recordFocus:null;
  const draftKey=`${view.runId}:${view.candidate!.digest}:${view.review?.digest??'draft'}`,cached=drafts.get(draftKey);
  const {draft:reviewDraft,setDraft:setReviewDraft,undo:undoDraft,redo:redoDraft,pastCount,futureCount}=useDraftHistory<ReviewDraft>(()=>structuredClone(cached??{output:base,reason:'',assessments:{},waivers:{}}));
  const {output,reason,assessments,waivers}=reviewDraft;
  const setOutput=(output:OutlineOutput)=>setReviewDraft(before=>({...before,output})),setReason=(reason:string)=>setReviewDraft(before=>({...before,reason}));
  const setAssessments=(assessments:ReviewDraft['assessments'])=>setReviewDraft(before=>({...before,assessments})),setWaivers=(waivers:ReviewDraft['waivers'])=>setReviewDraft(before=>({...before,waivers}));
  const [originalChoice,setOriginalChoice]=useState(()=>({focus:recordFocus,original:recordFocus?.reference.selection.variant==='candidate'}));
  // A return changes the displayed variant without remounting or replacing the live editing draft.
  const original=originalChoice.focus===recordFocus?originalChoice.original:recordFocus?.reference.selection.variant==='candidate';
  const setOriginal=(value:boolean)=>setOriginalChoice({focus:recordFocus,original:value});
  const [issueFocus,setIssueFocus]=useState<OutlineIssueFocus|null>(null),[locationMessage,setLocationMessage]=useState(''),locationSequence=useRef(0),locationBinding=useRef({view,output,busy:!!p.busy,active:p.active!==false});locationBinding.current={view,output,busy:!!p.busy,active:p.active!==false};
  const latest=useRef(reviewDraft);latest.current=reviewDraft;
  const draftBinding=useRef({view,output,reason,assessments,waivers,original,active:p.active!==false,busy:!!p.busy,canReview:p.canReview});draftBinding.current={view,output,reason,assessments,waivers,original,active:p.active!==false,busy:!!p.busy,canReview:p.canReview};
  // In-memory drafts survive record navigation, while the keyed workbench discards every draft on identity/project changes.
  useEffect(()=>()=>{if(!view.review)drafts.set(draftKey,latest.current);},[draftKey,drafts]);
  useEffect(()=>{setIssueFocus(null);},[p.recordFocus]);
  const terminal=!!view.review;const disabled=!p.canReview||!!p.busy||view.sourceChanged||terminal;const inspection=inspectOutlineDraft(view,output);
  const historyBinding=useRef({view,draft:reviewDraft,disabled,active:p.active!==false,recordFocus});historyBinding.current={view,draft:reviewDraft,disabled,active:p.active!==false,recordFocus};
  const travelHistory=(direction:'undo'|'redo')=>{
    const actual=historyBinding.current;
    if(actual.view!==view||actual.draft!==reviewDraft||actual.disabled||!actual.active||actual.recordFocus!==recordFocus||(direction==='undo'?pastCount===0:futureCount===0))return;
    if(direction==='undo')undoDraft(reviewDraft);else redoDraft(reviewDraft);
    setOriginal(false);setIssueFocus(null);setLocationMessage('');
  };
  const ablations=view.brief.auxiliaryGenres.filter(g=>assessments[g]?.judgment).map(genre=>({genre,...assessments[genre]!}));
  const required=inspection.report?outlineRequiredIssues(inspection.report,output,ablations):null;
  const decision=outlineDecision(view,output,ablations,(required??[]).filter(issue=>waivers[issue.id]?.trim()).map(issue=>({issueId:issue.id,reason:waivers[issue.id]!})));
  const recordKey=JSON.stringify([view.runId,view.runDigest,view.candidate!.digest,view.review?.digest??null]),shown=original?view.candidate!.output:view.review?.status==='reviewed'?view.review.output:terminal?view.candidate!.output:output,navigationDisabled=!!p.busy||p.active===false;
  const locate=(issueId:string,issuePath:string,location:OutlineIssueLocation,variant:OutlineIssueFocus['variant'])=>{
    const binding=locationBinding.current;if(binding.view!==view||binding.output!==output||binding.busy||!binding.active)return;
    const actual=variant==='draft'?output:variant==='candidate'?view.candidate!.output:view.review?.status==='reviewed'?view.review.output:null;
    const target=actual?outlineIssueLocation(actual,location.tokens.join('.')):null;if(!actual||!target||target.section!==location.section||outlineEditorPathKey(target.tokens)!==outlineEditorPathKey(location.tokens)){setIssueFocus(null);setLocationMessage('原问题未对应当前版本的可靠位置，请重新核对原记录。');return;}
    setOriginal(variant==='candidate');setIssueFocus(Object.freeze({sequence:++locationSequence.current,output:actual,recordKey,variant,issueId,issuePath,location:Object.freeze({...location,tokens:Object.freeze([...location.tokens])})}));setLocationMessage('');
  };
  const changeOutput=(next:OutlineOutput)=>{if(disabled||original)return;setIssueFocus(null);setLocationMessage('');setOutput(next);};
  const restoreFile=(file:OutlineDraftFile,baseline:OutlineDraftSnapshot):boolean=>{
    const actual=draftBinding.current;
    if(!p.draftOwner||!actual.active||actual.busy||!actual.canReview||actual.view!==view||actual.view.sourceChanged||actual.view.review!==null||actual.output!==baseline.output||actual.reason!==baseline.reason||actual.assessments!==baseline.assessments||actual.waivers!==baseline.waivers||actual.original!==baseline.original||outlineDraftFileMatch(file,p.draftOwner,actual.view)!=='same_record')return false;
    const restored=outlineDraftFileSnapshot(file);setReviewDraft({output:restored.output,reason:restored.reason,assessments:restored.assessments,waivers:restored.waivers});setOriginal(restored.original);setIssueFocus(null);setLocationMessage('已恢复本地正文、判断与所有原理由，尚未保存人审；请按当前草稿重新处理实际问题。');return true;
  };
  const shownVariant=original||view.review?.status==='rejected'?'candidate':view.review?.status==='reviewed'?'reviewed':'draft';
  const locateFieldDifference=(path:string,compared:OutlineOutput,variant:'draft'|'reviewed')=>{
    const binding=locationBinding.current;if(binding.view!==view||binding.output!==output||binding.busy||!binding.active)return;
    const actual=variant==='reviewed'?view.review?.status==='reviewed'?view.review.output:null:view.review===null?output:null;if(!actual||actual!==compared)return;
    const location=outlineFieldLocation(actual,path);if(!location){setLocationMessage('此右侧字段没有可靠的原编辑项位置，完整差异仍保留，未选择相似条目。');return;}locate(`field-difference:${path}`,path,location,variant);
  };
  return <section className="outline-review"><div className="outline-section-heading"><div><span className="outline-kicker">03 / HUMAN REVIEW</span><h2>{base.adaptation.title}</h2></div><span className="outline-seal">{terminal?'审阅留档':'待审阅'}</span></div>
    <div className="outline-actions"><button type="button" aria-pressed={!original} onClick={()=>{setIssueFocus(null);setOriginal(false);}}>{view.review?.status==='reviewed'?'人改审阅结果':'我的编辑草稿'}</button><button type="button" aria-pressed={original} onClick={()=>{setIssueFocus(null);setOriginal(true);}}>原候选</button></div>
    {!terminal&&<section className="outline-review-history" aria-label="五件套完整审稿草稿撤回与重做"><div><button type="button" disabled={disabled||p.active===false||pastCount===0} onClick={()=>travelHistory('undo')}>撤回上一步审稿修改</button><button type="button" disabled={disabled||p.active===false||futureCount===0} onClick={()=>travelHistory('redo')}>重做上一步审稿修改</button><span role="status">可撤回 {pastCount} 步 · 可重做 {futureCount} 步</span></div><p>最近 20 步完整保留正文、抽离判断、判断理由、全部豁免与拒绝理由。继续修改会清除旧重做分支；载入文件算一步，查看方式和定位单独保留。切记录后恢复当前草稿，历史重新开始。</p></section>}
    {p.draftOwner&&!terminal&&<OutlineDraftFilePane owner={p.draftOwner} view={view} snapshot={{...latest.current,original}} active={p.active!==false} blocked={!!p.busy} editable={!disabled} onRestore={restoreFile}/>}
    {p.exportScope&&<OutlineRecordExportPane key={JSON.stringify([p.exportScope.tenantId,p.exportScope.projectKey,view.runId,view.candidate!.digest,view.review?.digest??null])} scope={p.exportScope} view={view} active={p.active!==false} blocked={!!p.busy}/>}
    <OutlineFieldComparePane view={view} draft={output} active={p.active!==false} busy={!!p.busy} onLocate={locateFieldDifference}/>
    <OutlineEmotionCurvePane output={shown} variant={shownVariant} lowEmotionBelow={view.brief.thresholds.lowEmotionBelow} interactive={p.active!==false&&!p.busy}/>
    <OutlineAblationEvidencePane output={shown} variant={shownVariant} genreNames={genres} interactive={p.active!==false&&!p.busy}/>
    <OutlineSeasonEnginePane output={shown} variant={shownVariant} interactive={p.active!==false&&!p.busy}/>
    {view.review&&<p className="outline-audit">{view.review.status==='reviewed'?'已确认':'已拒绝'} · {view.review.actorId} · {view.review.at}{view.review.status==='rejected'?` · ${view.review.reason}`:''}</p>}
    {view.review?.status==='reviewed'&&<details className="outline-section"><summary>已保存的人审依据</summary>{view.review.ablations.map(item=><p key={item.genre}>{genres[item.genre]} · {item.judgment==='participates'?'参与主线':'仅为标签'}：{item.reason}</p>)}{view.review.report.issues.map(issue=><article className="outline-issue" key={issue.id}><h4>{issue.detail}</h4><small>{issue.path}</small><IssueLocations locations={outlineIssueLocations(view.review!.status==='reviewed'?view.review!.output:shown,issue)} disabled={navigationDisabled} onLocate={location=>locate(issue.id,issue.path,location,'reviewed')}/><p>{view.review?.status==='reviewed'?(view.review.waivers.find(waiver=>waiver.issueId===issue.id)?.reason??'已结合独立抽离判断处理。'):''}</p></article>)}</details>}
    {locationMessage&&<p className="outline-warning" role="status">{locationMessage}</p>}<OutlineEditor output={shown} source={view.source} onChange={changeOutput} disabled={disabled||original} navigationDisabled={navigationDisabled} {...(issueFocus?.recordKey===recordKey&&issueFocus.output===shown?{issueFocus}:{})}/>
    {original&&<details className="outline-section"><summary>原候选的规则问题（只读）</summary>{view.candidate!.report.issues.map(issue=><article className="outline-issue" key={issue.id}><h4>{issue.detail}</h4><small>{issue.path}</small><IssueLocations locations={outlineIssueLocations(view.candidate!.output,issue)} disabled={navigationDisabled} onLocate={location=>locate(issue.id,issue.path,location,'candidate')}/></article>)}</details>}
    {!terminal&&<><section className="outline-section"><h3>当前编辑草稿的逐项审阅</h3><p className="outline-hint">修改后按当前内容重新检查引用和剧作规则。阈值提示由你判断，豁免需要逐项说明理由。{original?'目前正在查看原候选，定位下方问题会明确切回编辑草稿。':''}</p>
      {!inspection.valid&&<ul className="outline-issues">{inspection.issues.map((issue,index)=><li key={index}>{issue}</li>)}</ul>}{!inspection.valid&&inspection.locations.map((row,index)=>{const location=outlineIssueLocation(output,row.path);return <div key={`${index}:${row.code}:${row.path}`}><code>{row.path}</code><IssueLocations locations={location?[location]:[]} disabled={navigationDisabled} onLocate={target=>locate(`field:${row.code}:${row.path}`,row.path,target,'draft')}/></div>;})}
      <h3>抽离判断</h3>{view.brief.auxiliaryGenres.length===0&&<p>本简报没有辅助题材，无需抽离判断。</p>}{view.brief.auxiliaryGenres.map(genre=><fieldset key={genre} className="outline-assessment" disabled={disabled}><legend>{genres[genre]}</legend><label className="outline-field"><span>{genres[genre]}是否真正参与主线</span><select aria-label={`${genres[genre]}是否真正参与主线`} value={assessments[genre]?.judgment??''} onChange={event=>setAssessments({...assessments,[genre]:{judgment:event.target.value as 'participates'|'label_only',reason:assessments[genre]?.reason??''}})}><option value="" disabled>请独立判断</option><option value="participates">参与主线，抽离会改变故事</option><option value="label_only">仅为标签，需要明确豁免</option></select></label><TextField label={`${genres[genre]}判断理由`} value={assessments[genre]?.reason??''} onChange={text=>setAssessments({...assessments,[genre]:{judgment:assessments[genre]?.judgment??'',reason:text}})} max={1000} disabled={disabled}/></fieldset>)}
      {inspection.report?.issues.map(issue=><article className="outline-issue" key={issue.id}><h4>{issue.detail}</h4><small>{issue.path} · {issue.episodeNumbers.length?`第${issue.episodeNumbers.join('、')}集`:'整季'}</small><IssueLocations locations={outlineIssueLocations(output,issue)} disabled={navigationDisabled} onLocate={location=>locate(issue.id,issue.path,location,'draft')}/>{(required??[]).some(row=>row.id===issue.id)?<TextField label={`豁免理由：${issue.id}`} value={waivers[issue.id]??''} max={1000} disabled={disabled} onChange={text=>setWaivers({...waivers,[issue.id]:text})}/>:<p className="outline-hint">结合以上抽离判断核对是否需要豁免。</p>}</article>)}
    </section><div className="outline-actions"><button type="button" className="button primary" disabled={disabled||!decision||original} onClick={()=>{if(decision)p.onConfirm(decision);}}>确认并保存人审</button></div><TextField label="拒绝理由" value={reason} onChange={setReason} max={1000} disabled={disabled}/><button type="button" disabled={disabled||!reason.trim()} onClick={()=>p.onReject(reason)}>拒绝这份候选</button></>}
    {!p.canReview&&<p className="outline-warning">当前账号仅可查看，不能保存人审。</p>}
    <p className="outline-footnote">{p.capabilities?.formalAdoption?'人审与正式候选分别保存，请在下方明确准备并采用。':'正式采用尚未开放。候选、人改内容与审阅记录保存在大纲中，资产清单仅表达规划。'}</p>
  </section>;
}
export function OutlineWorkbench(p:OutlineWorkbenchProps){
  const drafts=useRef(new Map<string,ReviewDraft>());
  const status=p.status?.runId===p.detail?.runId?p.status:p.detail;
  return <section className="outline-workbench" aria-label="剧作大纲"><header className="outline-header"><div><span className="outline-kicker">CAMERY / STORY ARCHITECTURE</span><h1>剧作大纲<span>从故事，到一季的骨架</span></h1></div><div className="outline-actions"><button type="button" onClick={p.onRefresh}>刷新记录</button><button type="button" disabled={!!p.busy} onClick={p.onNew}>新建简报</button></div></header>
    {p.error&&<p role="alert" className="outline-notice outline-warning">{p.error}</p>}{p.message&&status?.state!=='failed'&&status?.state!=='blocked'&&status?.state!=='cancelled'&&<p role="status" className="outline-notice">{p.message}</p>}{p.busy&&<p role="status" className="outline-notice">{p.busy}</p>}
    <div className="outline-layout"><aside className="outline-library"><Library title="已审阅来源" more={!!p.sources?.nextCursor} onMore={p.onMoreSources}><label className="outline-field"><span>来源类型</span><select aria-label="来源类型" value={p.kind} onChange={event=>p.onKind(event.target.value as 'development'|'bible')}><option value="development">原创开发</option><option value="bible">StoryBible</option></select></label>{!p.sources?.items.length&&<p className="outline-hint">暂无可选的已审阅来源。</p>}{p.sources?.items.map(({source,createdAt})=><button type="button" className="outline-library-item" key={source.runId} aria-pressed={JSON.stringify(source)===JSON.stringify(p.selection)} onClick={()=>p.onSource(source)}><strong>{source.kind==='development'?'原创开发':'StoryBible'} · {source.runId}</strong><small>{formatOutlineTime(createdAt)}</small></button>)}</Library>
    <Library title="已保存简报" more={!!p.briefs?.nextCursor} onMore={p.onMoreBriefs}>{p.briefs?.items.map(brief=><button type="button" className="outline-library-item" key={brief.briefId} onClick={()=>p.onOpenBrief(brief.briefId)}><strong>{brief.notesPreview}</strong><small>修订 {brief.revision} · {formatOutlineTime(brief.createdAt)}</small></button>)}</Library>
    <Library title="大纲记录" more={!!p.runs?.nextCursor} onMore={p.onMoreRuns}>{p.runs?.items.map(run=>{const liveState=run.runId===p.detail?.runId?status?.state:undefined;const stateLabel=liveState?states[liveState]:run.reviewStatus==='reviewed'?'人审已保存':run.reviewStatus==='rejected'?'已拒绝':run.candidateDigest?'待审阅':'生成记录';const tone=liveState==='failed'||liveState==='blocked'||liveState==='cancelled'||run.reviewStatus==='rejected'?'is-danger':liveState==='reviewed'||run.reviewStatus==='reviewed'?'is-success':liveState==='awaiting_review'||run.candidateDigest?'is-warn':'is-info';return <button type="button" className="outline-library-item" key={run.runId} aria-pressed={run.runId===p.detail?.runId} onClick={()=>p.onOpenRun(run.runId)}><span className={`outline-run-pill ${tone}`}>{stateLabel}</span><strong>{run.runId}</strong><small>{formatOutlineTime(run.createdAt)}</small></button>;})}</Library></aside>
    <div className="outline-manuscript"><Composer key={`${p.composeVersion}:${p.detail?.runId??'none'}`} p={p}/>{p.detail&&<><section className="outline-run-heading"><span className="outline-kicker">02 / OUTLINE RECORD</span><h2>{states[status!.state]}</h2><p className="outline-audit">{p.detail.runId} · 简报修订 {p.detail.briefRevision} · {formatOutlineTime(p.detail.createdAt)}</p>{status?.sourceChanged&&<p className="outline-warning">来源已变化。保留原记录供核对；请载入最新来源和简报创建新运行。</p>}{status?.state==='reconciling'&&<p className="outline-warning">模型结果尚不确定，等待受信管理流程对账。刷新和重试不会重新调用模型。</p>}<SourceMaterial source={p.detail.source}/></section>{p.detail.candidate?<Review key={`${p.detail.runId}:${p.detail.candidate.digest}:${p.detail.review?.digest??'draft'}`} view={status?.sourceChanged?{...p.detail,sourceChanged:true}:p.detail} p={p} drafts={drafts.current}/>:status?.state==='failed'||status?.state==='blocked'||status?.state==='cancelled'?<div className="outline-failed-box" role="alert"><strong>{states[status.state]}</strong><p>本次生成未能产出通过结构校验的大纲候选（常见原因：模型返回字段不完整或引用校验未通过）。原简报与来源已保留，可展开上方「01 / 创作简报」点击「明确开始生成大纲」发起一次新的生成。</p></div>:<p className="outline-empty">候选尚未就绪，可稍后从“大纲记录”恢复。</p>}</>}{p.formal}</div></div>
  </section>;
}
