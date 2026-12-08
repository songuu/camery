import {useEffect,useRef,useState} from 'react';
import type {ShootabilityReport} from '@camery/ir/shootability';
import type {ApiClient} from './api.js';
import {ApiError} from './api.js';
import {SHOOTABILITY_COST_DRAFT_BYTES,readShootabilityCostDraftFile,exportShootabilityCostDraft,shootabilityCostDraftMatch,shootabilityCostKinds,shootabilityCostNames,type ShootabilityCostDraft,type ShootabilityCostDraftFile,type ShootabilityCostDraftOwner,type ShootabilityCostDraftMatch} from './shootability-cost-draft.js';
import './shootability-cost-draft.css';

interface Props{client:ApiClient;generation:number;owner:ShootabilityCostDraftOwner;report:ShootabilityReport;draft:ShootabilityCostDraft;active:boolean;blocked:boolean;onApply:(draft:ShootabilityCostDraft)=>void}
const matchText:Record<ShootabilityCostDraftMatch,string>={same_version:'文件记录的来源版本与本页已读来源相同；载入仍只替换人工假设。',source_changed:'来源版本已变化；可将原人工假设载入本页，随后按当前正式源明确重新估算。',different_owner:'文件记录的租户或用户与当前工作区不一致，不能载入本页。',different_project:'文件记录的业务项目、原生项目或 package 不同，不能载入本页。',different_scope:'文件记录的项目／分集范围与本页不同，不能载入本页。',different_schema:'文件记录的源 Schema 或规则版本不同，不能载入本页。'};
function message(problem:unknown){return problem instanceof ApiError&&problem.code==='INPUT_LIMIT'?'草稿文件超过 32 KiB 预算，没有载入截断内容。':'草稿文件格式、原范围或输入字段不符合本地草稿协议；当前输入保持。';}
export function ShootabilityCostDraftPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,tenantId:props.owner.tenantId,projectKey:props.owner.projectKey,subjectId:props.owner.subjectId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.tenantId!==props.owner.tenantId||scope.current.projectKey!==props.owner.projectKey||scope.current.subjectId!==props.owner.subjectId)scope.current={client:props.client,generation:props.generation,tenantId:props.owner.tenantId,projectKey:props.owner.projectKey,subjectId:props.owner.subjectId,key:scope.current.key+1};
  return <DraftSession key={scope.current.key} {...props}/>;
}
function DraftSession(props:Props){
  const [imported,setImported]=useState<ShootabilityCostDraftFile|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),latest=useRef(props),epoch=useRef(0);latest.current=props;
  const available=props.active&&!props.blocked&&!busy,match=imported?shootabilityCostDraftMatch(imported,props.owner,props.report):null,canApply=match==='same_version'||match==='source_changed';
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked){epoch.current++;setBusy(false);}},[props.active,props.blocked]);
  const readFile=async(file:File)=>{
    if(!latest.current.active||latest.current.blocked)return;const ticket=++epoch.current;setBusy(true);setError('');setNotice('');setImported(null);
    const current=()=>alive.current&&epoch.current===ticket&&latest.current.active&&!latest.current.blocked;
    try{if(file.size>SHOOTABILITY_COST_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(!current())return;const value=readShootabilityCostDraftFile(bytes);if(!current())return;setImported(value);setNotice('本地文件已读入预览，当前价格草稿和估算结果保持。');}
    catch(problem){if(current())setError(message(problem));}finally{if(alive.current&&epoch.current===ticket)setBusy(false);}
  };
  const exportDraft=()=>{const current=latest.current;if(!current.active||current.blocked||busy)return;setError('');try{exportShootabilityCostDraft(current.owner,current.report,current.draft);setNotice('当前原始输入已交给浏览器保存为本地草稿文件，未写入项目。');}catch(problem){setError(message(problem));}};
  const apply=()=>{const current=latest.current;if(!current.active||current.blocked||busy||!imported)return;const result=shootabilityCostDraftMatch(imported,current.owner,current.report);if(result!=='same_version'&&result!=='source_changed')return;current.onApply(imported.draft);setNotice('已替换本页人工假设，保留文件中的币种与原输入；上次估算没有重算，请按当前正式源明确估算。');setError('');};
  return <section className="shoot-cost-draft" aria-label="本地成本草稿文件"><header><div><p>LOCAL / COST ASSUMPTIONS</p><h2>把这份计价口径带走。</h2></div><button type="button" disabled={!available} onClick={exportDraft}>导出当前输入草稿</button></header>
    <p>草稿文件只保留原币种、计划数量、计入项、单价输入和说明。未填完整的金额及未计入项的原输入也会保留；文件不包含可采纳的预算合计，不做汇率换算。</p>
    <label>读取本地草稿预览<input type="file" accept=".json,application/json" disabled={!available} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void readFile(file);}}/></label><small>最多 32 KiB · 仅本地读取 · 不自动载入或估算</small>
    {busy&&<p role="status">正在读取草稿文件…</p>}{error&&<p className="shoot-cost-draft-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {imported&&match&&<section className="shoot-cost-draft-preview"><header><h3>文件中的原始输入</h3><button type="button" disabled={!available} onClick={()=>{setImported(null);setNotice('已关闭本地预览，当前价格草稿保持。');}}>关闭文件预览</button></header>
      <dl><div><dt>文件保存时间</dt><dd>{imported.savedAt}</dd></div><div><dt>文件记录的租户／用户</dt><dd>{imported.owner.tenantId} / {imported.owner.subjectId}</dd></div><div><dt>业务项目 / 原生项目 / package</dt><dd>{imported.owner.projectKey} / {imported.source.projectId} / {imported.source.packageId}</dd></div><div><dt>原范围</dt><dd>{imported.scope.kind==='project'?'全项目':`分集 ${imported.scope.episodeId}`}</dd></div><div><dt>文件源版本 / 本页已读源版本</dt><dd>r{imported.source.snapshotRevision} / w{imported.source.writeVersion} → r{props.report.source.snapshotRevision} / w{props.report.source.writeVersion}</dd></div><div><dt>原币种</dt><dd>{imported.draft.currency}</dd></div><div><dt>原计划总场次／含复杂度场次输入</dt><dd>{JSON.stringify(imported.draft.plannedSceneCount)} / {JSON.stringify(imported.draft.plannedRiskSceneCount)}</dd></div></dl>
      <div className="shoot-cost-draft-table"><table><caption>完整原始单价输入 · {imported.draft.currency}，空字符串仍为空</caption><thead><tr><th scope="col">项目</th><th scope="col">计入</th><th scope="col">低单价输入</th><th scope="col">高单价输入</th></tr></thead><tbody>{shootabilityCostKinds.map(kind=>{const value=imported.draft.rates[kind];return <tr key={kind}><th scope="row">{shootabilityCostNames[kind]}</th><td>{value.included?'是':'否'}</td><td><code>{JSON.stringify(value.low)}</code></td><td><code>{JSON.stringify(value.high)}</code></td></tr>;})}</tbody></table></div><h4>完整原口径说明</h4><div className="shoot-cost-draft-note">{imported.draft.note||'（原输入为空）'}</div><p>{matchText[match]}</p><p>载入会替换本页全部人工假设；现有估算仍按它自身的源版本和原假设保留，请重新估算。</p><button type="button" disabled={!available||!canApply} onClick={apply}>用文件中的原输入替换本页草稿</button>
    </section>}
  </section>;
}
