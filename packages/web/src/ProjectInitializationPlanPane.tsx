import {useEffect,useRef,useState} from 'react';
import {ProjectInitializationPlanSchema,type ProjectInitializationPlan,type ProjectInitializationScope} from '@camery/ir/project-initialization-plan';
import {captureProjectInitializationPlan,exportProjectInitializationPlan} from './project-initialization-plan.js';
import {ApiError} from './api.js';

interface Props{scope:ProjectInitializationScope;active:boolean;blocked:boolean;available:boolean;canAct:()=>boolean;canPrepare:()=>boolean;onRefresh:()=>void}
interface Fields{title:string;scopeLabel:string;episodeCount:string}
export function ProjectInitializationPlanPane(props:Props){
  const scopeKey=JSON.stringify([props.scope.tenantId,props.scope.projectKey,props.scope.subjectId]);
  return <PlanSession key={scopeKey} {...props}/>;
}
/** Local proposal only. Actual binding, command freeze and DB writes belong to the explicit trusted installer. */
function PlanSession({scope,active,blocked,available,canAct,canPrepare,onRefresh}:Props){
  const [fields,setFields]=useState<Fields>({title:'',scopeLabel:'阶段一剧本开发',episodeCount:'10'}),[plan,setPlan]=useState<ProjectInitializationPlan|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),initializationId=useRef<string|null>(null),frozen=useRef<ProjectInitializationPlan|null>(null),inputs=useRef(fields),owner=useRef({scope,active,blocked,available,canAct,canPrepare,onRefresh});inputs.current=fields;owner.current={scope,active,blocked,available,canAct,canPrepare,onRefresh};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const usable=()=>alive.current&&owner.current.active&&!owner.current.blocked&&owner.current.canAct();
  const preparable=()=>usable()&&owner.current.available&&owner.current.canPrepare();
  const valid=ProjectInitializationPlanSchema.safeParse({schema:'camery.project-initialization-plan/v1',scope,project:{initializationId:initializationId.current??'new-plan',title:fields.title,scopeLabel:fields.scopeLabel,episodeCount:Number(fields.episodeCount)}}).success;
  const change=(next:Fields)=>{if(!preparable()||frozen.current)return;inputs.current=next;setFields(next);setError('');setNotice('');};
  const failed=(problem:unknown)=>setError(problem instanceof ApiError&&problem.code==='INPUT_LIMIT'?'完整计划超过 8 KiB，没有截断或导出部分字段。':'完整计划未生成或未交给浏览器，请核对标题、范围和 1–100 集计划；原填写内容保留。');
  const freeze=()=>{
    if(!preparable()||frozen.current)return;
    try{const id=initializationId.current??=`project-init-${crypto.randomUUID()}`,values=inputs.current,next=captureProjectInitializationPlan({schema:'camery.project-initialization-plan/v1',scope:owner.current.scope,project:{initializationId:id,title:values.title,scopeLabel:values.scopeLabel,episodeCount:Number(values.episodeCount)}});frozen.current=next;setPlan(next);setError('');setNotice('计划已固定在当前窗口，可以导出交给安装操作者准备和执行。');}catch(problem){failed(problem);}
  };
  const download=()=>{const original=frozen.current;if(!usable()||!original||original!==plan)return;try{exportProjectInitializationPlan(original);setError('');setNotice('完整计划已交给浏览器下载。请从原文件继续，安装完成后重新读取项目记录。');}catch(problem){failed(problem);}};
  if(!available&&!plan)return null;
  return <section className="project-guide-initialization" aria-label="正式项目初始化计划"><header><p className="project-guide-kicker">PROJECT / 正式起点</p><h2>{available?'为当前项目补齐正式内容':'本窗口的初始化计划'}</h2><p>{available?'本次读取显示项目尚未关联正式内容。填写项目计划，导出给安装操作者准备并执行。':'原计划保留供核对和备份；项目是否已经关联正式内容，以最新读取为准。'}</p></header>
    <dl className="project-guide-plan-scope"><div><dt>业务项目</dt><dd>{scope.projectKey}</dd></div><div><dt>租户</dt><dd>{scope.tenantId}</dd></div><div><dt>计划提交人</dt><dd>{scope.subjectId}</dd></div></dl>
    {error&&<p className="project-guide-error" role="alert">{error}</p>}{notice&&<p className="project-guide-plan-notice" role="status">{notice}</p>}
    {!plan?<form onSubmit={event=>{event.preventDefault();freeze();}}><fieldset disabled={!active||blocked||!available}><legend>初始化计划</legend><label>项目标题<input value={fields.title} maxLength={120} required onChange={event=>change({...inputs.current,title:event.target.value})}/></label><label>开发范围<input value={fields.scopeLabel} maxLength={200} required onChange={event=>change({...inputs.current,scopeLabel:event.target.value})}/></label><label>计划集数<input type="number" min={1} max={100} step={1} required value={fields.episodeCount} onChange={event=>change({...inputs.current,episodeCount:event.target.value})}/></label><p>计划集数用于后续开发。初始化得到空的正式项目，实际分集仍由大纲采用建立。</p><button type="submit" disabled={!valid||!active||blocked||!available}>固定这份计划</button></fieldset></form>:<><div className="project-guide-plan-summary"><h3>{plan.project.title}</h3><p>{plan.project.scopeLabel} · 计划 {plan.project.episodeCount} 集</p><p>计划编号 <code>{plan.project.initializationId}</code></p><button type="button" disabled={!active||blocked} onClick={download}>导出完整初始化计划</button><button type="button" disabled={!active||blocked||!available} onClick={()=>{if(!preparable()||frozen.current!==plan)return;frozen.current=null;setPlan(null);setError('');setNotice('已返回编辑，保留原计划编号。修改后请交给安装操作者重新准备，已导出的原文件仍独立保留。');}}>返回编辑（保留编号）</button><details><summary>完整计划文件内容</summary><pre>{JSON.stringify(plan,null,2)}</pre></details></div><p>这份文件是初始化提案，不是已登记身份、可执行请求或正式项目回执。原执行结果请由安装操作者沿原请求文件恢复。</p></>}
    <button type="button" disabled={!active||blocked} onClick={()=>{if(usable())owner.current.onRefresh();}}>重新读取当前项目记录</button>
  </section>;
}
