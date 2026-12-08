import {useState} from 'react';
import type {OutlineRunView} from '@camery/script/outline/http';
import {downloadOutlineRecord,OutlineExportError,type OutlineExportScope,type OutlineExportVariant,type OutlineExportFormat} from './outline-record-export.js';
import './outline-record-export.css';

interface Props{scope:OutlineExportScope;view:OutlineRunView;active:boolean;blocked:boolean}
export function OutlineRecordExportPane({scope,view,active,blocked}:Props){
  const [notice,setNotice]=useState<{view:OutlineRunView;text:string;error:boolean}|null>(null);
  const bound=!!view.candidate&&view.candidateDigest===view.candidate.digest&&(view.review===null||view.review.candidateDigest===view.candidate.digest),disabled=!active||blocked||!bound;
  function save(variant:OutlineExportVariant,format:OutlineExportFormat){
    if(disabled||variant==='reviewed'&&view.review?.status!=='reviewed')return;
    try{downloadOutlineRecord(scope,view,variant,format);setNotice({view,text:'已向浏览器发起该已存变体的文件下载。',error:false});}
    catch(problem){setNotice({view,text:problem instanceof OutlineExportError?(problem.code==='INPUT_LIMIT'?'原文件超过 8 MiB 导出预算，未下载截断文件。':'该已存记录暂不能生成可靠的导出文件，请重新读取原记录。'):'浏览器未能发起下载，请重试。',error:true});}
  }
  return <section className="outline-record-export" aria-label="已存五件套与分集地图导出"><header><div><p>OUTLINE / TAKE AWAY</p><h3>带走这份大纲</h3></div><span>TXT · CSV</span></header>
    <p>分别导出原候选或实际已存人改结果。TXT 含完整五件套、配方、PlotUnit、季引擎、原报告和已存审阅理由；CSV 含全部分集与原节拍，按原数组顺序保留引用。</p>
    <div className="outline-export-variants">{(['candidate','reviewed'] as const).map(variant=><div key={variant}><h4>{variant==='candidate'?'原候选':'已存人改结果'}</h4>{variant==='reviewed'&&view.review?.status!=='reviewed'?<p>{view.review?.status==='rejected'?'原记录已拒绝，没有已存人改正文。':'人改尚未保存；编辑草稿继续保留在原编辑器中。'}</p>:<div className="outline-actions"><button type="button" disabled={disabled} onClick={()=>save(variant,'text')}>下载{variant==='candidate'?'原候选':'已存人改'} TXT</button><button type="button" disabled={disabled} onClick={()=>save(variant,'episodes_csv')}>下载{variant==='candidate'?'原候选':'已存人改'}分集 CSV</button></div>}</div>)}</div>
    {view.sourceChanged&&<p className="outline-export-warning">原来源已变化。文件沿用这份历史记录，并保留原变化标记。</p>}{!bound&&<p className="outline-export-warning">原候选与审阅引用不一致，导出暂不可用。</p>}
    <p>文件附原运行与摘要、原来源引用及变体身份。当前未保存编辑稿不包含在内；资产、时长与付费点仍是规划。原生采用和交接证明、法务签核未加载。</p>
    {notice?.view===view&&<p role={notice.error?'alert':'status'} className={notice.error?'outline-export-warning':''}>{notice.text}</p>}
  </section>;
}
