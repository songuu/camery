import {useEffect,useRef,useState} from 'react';
import {ApiError,type ApiClient} from './api.js';
import {projectGuideSteps,projectGuideSuggestion,readProjectGuide,type ProjectGuideDestination,type ProjectGuideObservation,type ProjectGuideRoute} from './project-guide.js';
import {ProjectInitializationPlanPane} from './ProjectInitializationPlanPane.js';
import './project-guide.css';

interface Props{client:ApiClient;generation:number;projectId:string;tenantId:string;userId:string;active:boolean;onNavigate:(destination:ProjectGuideDestination)=>void;onFailure:(problem:unknown)=>void}
const routes:ReadonlyArray<{id:ProjectGuideRoute;number:string;title:string;description:string}>=[
  {id:'adaptation',number:'A',title:'从原作改编',description:'小说或剧本 → 故事材料 → 五件套与分集'},
  {id:'original',number:'B',title:'从一句话原创',description:'创意简报 → 世界与人物 → 分集开发'},
  {id:'adopted',number:'C',title:'接续正式大纲',description:'核对已采用规划 → 多集制片 → 剧本与四账'},
];
const destinationNames:Record<ProjectGuideDestination,string>={sources:'来源与阅读',bible:'知识提取与审阅',development:'原创开发',outline:'剧作大纲',crew:'剧组与多集进度',shootability:'可拍性画像', 'formal-script':'正式剧本与四账',editorial:'合规与质量审阅',versions:'版本对比'};
const evidenceNames={not_read:'尚未读取',observed:'记录已读取',unavailable:'本次未确认'};

/** No pending command lives here. Existing root workspaces retain their own intents during guide navigation. */
export function ProjectGuidePane(props:Props){
  const owner=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.tenantId,userId:props.userId,key:0}),old=owner.current;
  if(old.client!==props.client||old.generation!==props.generation||old.projectId!==props.projectId||old.tenantId!==props.tenantId||old.userId!==props.userId)owner.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.tenantId,userId:props.userId,key:old.key+1};
  return <GuideSession key={owner.current.key} {...props}/>;
}
function GuideSession({client,projectId,tenantId,userId,active,onNavigate,onFailure}:Props){
  const [route,setRoute]=useState<ProjectGuideRoute|null>(null),[observation,setObservation]=useState<ProjectGuideObservation|null>(null),[reading,setReading]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(active),epoch=useRef(0),controller=useRef<AbortController|null>(null),loading=useRef(false),callbacks=useRef({onNavigate,onFailure});visible.current=active;callbacks.current={onNavigate,onFailure};
  const observed=useRef<ProjectGuideObservation|null>(null);
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;loading.current=false;if(alive.current)setReading(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();},[active]);
  const open=(destination:ProjectGuideDestination)=>{if(!alive.current||!visible.current||loading.current)return;callbacks.current.onNavigate(destination);};
  async function read(){
    if(!alive.current||!visible.current||loading.current||!route)return;
    cancel();const ticket=epoch.current,abort=new AbortController();controller.current=abort;loading.current=true;observed.current=null;setReading(true);setObservation(null);setError('');
    const current=()=>alive.current&&visible.current&&!abort.signal.aborted&&ticket===epoch.current&&controller.current===abort;
    try{const value=await readProjectGuide(client,projectId,abort.signal);if(current()){observed.current=value;setObservation(value);}}
    catch(problem){if(current()){setError(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code)?'当前工作区已不可读取，请重新连接后再选择项目。':'本次项目记录未能收齐，请明确重新读取；现有业务命令仍保留。');if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))callbacks.current.onFailure(problem);}}
    finally{if(controller.current===abort){controller.current=null;loading.current=false;if(alive.current)setReading(false);}}
  }
  const steps=route?projectGuideSteps(route,observation):[],suggestion=route?projectGuideSuggestion(route,observation):null;
  return <section className="project-guide" aria-label="当前项目工作向导"><header className="project-guide-header"><div><p className="project-guide-kicker">CAMERY / PROJECT GUIDE</p><h1>把故事，带上制作轨道。</h1><p className="project-guide-intro">选择当前项目的起点，沿已有工作台继续。路线只在这个窗口保留；记录读取和实际业务操作分别进行。</p></div><div className="project-guide-project"><span>当前项目</span><strong>{projectId}</strong><details><summary>工作区身份</summary><p>租户 {tenantId}<br/>阅读用户 {userId}</p></details></div></header>
    {error&&<p className="project-guide-error" role="alert">{error}</p>}
    <ProjectInitializationPlanPane scope={{tenantId,projectKey:projectId,subjectId:userId}} active={active} blocked={reading} available={observation?.formal.status==='unavailable'&&observation.formal.code==='PROJECT_BINDING_MISSING'} canAct={()=>alive.current&&visible.current&&!loading.current} canPrepare={()=>observed.current===observation&&observed.current?.formal.status==='unavailable'&&observed.current.formal.code==='PROJECT_BINDING_MISSING'} onRefresh={()=>{void read();}}/>
    <div className="project-guide-layout"><aside className="project-guide-route"><fieldset disabled={reading}><legend>01 / 选择工作路线</legend>{routes.map(item=><label className={`project-guide-choice${route===item.id?' selected':''}`} key={item.id}><input type="radio" name="project-guide-route" value={item.id} checked={route===item.id} onChange={()=>{if(!alive.current||!visible.current||loading.current)return;setRoute(item.id);setError('');}}/><span className="project-guide-letter">{item.number}</span><span><strong>{item.title}</strong><small>{item.description}</small></span></label>)}</fieldset><div className="project-guide-read"><h2>读取当前项目记录</h2><p>仅读来源目录、运行摘要、正式快照数量和入口配置。各响应独立读取，不是整条流程的完成证明。</p><button type="button" disabled={!active||reading||!route} onClick={()=>{void read();}}>{reading?'正在读取项目记录…':observation?'明确重新读取项目记录':'明确读取项目记录'}</button>{reading&&<button type="button" onClick={cancel}>停止本次读取</button>}{observation&&<p className="project-guide-time">浏览器收齐响应：<time dateTime={observation.receivedAt}>{new Date(observation.receivedAt).toLocaleString('zh-CN')}</time><br/>以下均为这次读取结果，请在实际操作页核对当前条件。</p>}</div></aside>
      <section className="project-guide-path" aria-label="项目工作路线">{!route?<div className="project-guide-empty"><span>先选起点，再处理具体工作</span><h2>每份来源、每次审阅，<br/>都沿原记录继续。</h2><p>向导负责连接工作路线。生成、人工确认、正式采用和集末交接，仍在各自页面明确操作。</p></div>:<><div className="project-guide-path-heading"><p className="project-guide-kicker">02 / 工作路线</p><h2>{routes.find(item=>item.id===route)!.title}</h2><p>“记录已读取”只表示本次接口返回了信息，不表示该阶段已经完成。</p></div><ol className="project-guide-steps">{steps.map(step=><li key={step.id}><span className="project-guide-step-number">{step.number}</span><article><div className="project-guide-step-heading"><h3>{step.title}</h3><span className={`project-guide-evidence ${step.state}`}>{evidenceNames[step.state]}</span></div><p>{step.description}</p><p className="project-guide-observation">{step.observation}</p><button type="button" disabled={!active||reading} onClick={()=>open(step.destination)}>{step.action}<span aria-hidden="true"> ↗</span></button></article></li>)}</ol></>}
        {suggestion&&<aside className="project-guide-next"><p className="project-guide-kicker">建议先打开</p><h2>{destinationNames[suggestion.destination]}</h2><p>{suggestion.reason}</p><button type="button" disabled={!active||reading} onClick={()=>open(suggestion.destination)}>打开工作台 <span aria-hidden="true">→</span></button></aside>}
      </section></div><footer className="project-guide-footer"><div><h2>随时补充制作判断</h2><p>成本画像用于立项粗估，版本页用于核对候选和正式内容；进入页面不会自动保存或采用。</p></div><div><button type="button" disabled={!active||reading} onClick={()=>open('shootability')}>打开可拍性画像</button><button type="button" disabled={!active||reading} onClick={()=>open('versions')}>打开版本对比</button></div></footer>
  </section>;
}
