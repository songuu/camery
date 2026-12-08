import {useEffect,useRef,useState} from 'react';
import {TREND_CSV_COLUMNS,type TrendCsvMapping} from '@camery/ir/trend-intake-files';
import {TREND_CSV_MAPPING_TEMPLATE_BYTES,TrendCsvMappingTemplateError,createTrendCsvMappingTemplate,readTrendCsvMappingTemplate,trendCsvMappingTemplateMatches,trendCsvMappingTemplateBlob,type TrendCsvMappingTemplate} from './trend-csv-mapping-template.js';
import './trend-csv-mapping-template-styles.css';

export interface TrendCsvMappingSource{name:string;headers:readonly string[]}
interface Props{source:TrendCsvMappingSource;mapping:TrendCsvMapping|null;ignoredSourceHeaders:readonly string[];active:boolean;blocked:boolean;revision:number;getRevision:()=>number;getCurrentSource:()=>TrendCsvMappingSource|null;onApply:(template:TrendCsvMappingTemplate,source:TrendCsvMappingSource,revision:number)=>boolean}
interface Preview{template:TrendCsvMappingTemplate;name:string;source:TrendCsvMappingSource;revision:number;serial:number}
export function TrendCsvMappingTemplatePane({source,mapping,ignoredSourceHeaders,active,blocked,revision,getRevision,getCurrentSource,onApply}:Props){
  const alive=useRef(true),operation=useRef(0),reading=useRef(false),binding=useRef({source,active,blocked,serial:0});
  const [status,setStatus]=useState({serial:0,busy:false,error:''}),[preview,setPreview]=useState<Preview|null>(null);
  if(binding.current.source!==source||binding.current.active!==active||binding.current.blocked!==blocked){operation.current++;reading.current=false;binding.current={source,active,blocked,serial:binding.current.serial+1};}
  const serial=binding.current.serial,busy=status.serial===serial&&status.busy,error=status.serial===serial?status.error:'';
  const canAct=()=>alive.current&&binding.current.serial===serial&&binding.current.source===source&&binding.current.active&&!binding.current.blocked&&getCurrentSource()===source&&getRevision()===revision;
  const offered=preview&&preview.source===source&&preview.serial===serial&&preview.revision===revision?preview:null;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current++;};},[]);
  function cancel(){operation.current++;reading.current=false;if(alive.current)setStatus({serial:binding.current.serial,busy:false,error:''});}
  async function open(file:File){
    if(!canAct()||reading.current)return;
    const ticket=++operation.current,parentRevision=revision;reading.current=true;setPreview(null);setStatus({serial,busy:true,error:''});
    const sameJob=()=>alive.current&&operation.current===ticket&&binding.current.serial===serial;
    const current=()=>sameJob()&&canAct()&&getRevision()===parentRevision;
    try{
      if(file.size<1||file.size>TREND_CSV_MAPPING_TEMPLATE_BYTES)throw new TrendCsvMappingTemplateError(file.size>TREND_CSV_MAPPING_TEMPLATE_BYTES?'FILE_LIMIT':'INVALID_FILE');
      const bytes=new Uint8Array(await file.slice(0,TREND_CSV_MAPPING_TEMPLATE_BYTES+1).arrayBuffer());
      if(!current()){if(sameJob())setStatus({serial,busy:false,error:'当前原文件或草稿已变化，本次模板读取结果已丢弃。'});return;}
      const template=readTrendCsvMappingTemplate(bytes);
      if(!trendCsvMappingTemplateMatches(template,source.headers)){setStatus({serial,busy:false,error:'模板与当前 CSV 的完整原列目录不同，未改变当前映射。列名须完全相同；列顺序可以变化。'});return;}
      if(current())setPreview({template,name:file.name,source,revision:parentRevision,serial});
    }catch(problem){if(current())setStatus({serial,busy:false,error:problem instanceof TrendCsvMappingTemplateError&&problem.code==='FILE_LIMIT'?'完整映射模板超过 1 MiB，未读取截断内容。':'模板编码、结构、字段对应或明确忽略目录不符合格式，当前映射保留。'});}
    finally{if(sameJob()){reading.current=false;setStatus(before=>before.serial===serial?{...before,busy:false}:before);}}
  }
  function save(){
    if(!canAct()||reading.current||!mapping)return;
    try{
      const template=createTrendCsvMappingTemplate(source.headers,mapping,ignoredSourceHeaders),blob=trendCsvMappingTemplateBlob(template);
      if(!canAct())return;const url=URL.createObjectURL(blob);
      try{const link=document.createElement('a');link.href=url;link.download='trend-csv-mapping.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
      setStatus({serial,busy:false,error:''});
    }catch{setStatus({serial,busy:false,error:'当前已应用映射尚不能导出为完整模板；原文件和映射保留。'});}
  }
  function apply(){
    if(!canAct()||reading.current||!offered||getRevision()!==offered.revision)return;
    if(!trendCsvMappingTemplateMatches(offered.template,source.headers)||!onApply(offered.template,source,offered.revision)){setStatus({serial,busy:false,error:'原文件、映射或草稿已变化，未应用旧模板。请重新读取。'});return;}
    setPreview(null);setStatus({serial,busy:false,error:''});
  }
  return <section className="trend-csv-template" aria-label="可复用 CSV 列映射模板"><h4>复用这份列映射</h4><p>模板只含完整列名、字段对应和明确忽略目录。采集器、批次键及原数据不随模板保存。</p><div className="trend-batch-actions"><button type="button" disabled={!active||blocked||busy||!mapping} onClick={save}>导出已应用的映射模板</button><label>读取模板 JSON<input type="file" accept=".json,application/json" disabled={!active||blocked||busy} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label>{busy&&<button type="button" onClick={cancel}>停止本次模板读取</button>}</div><small>UTF-8 JSON，可带 BOM，完整模板最多 1 MiB。</small>{busy&&<p role="status">正在读取模板，当前映射和准备产物保留…</p>}{error&&<p className="trend-batch-error" role="alert">{error}</p>}{offered&&<div className="trend-csv-template-preview"><h5>待应用 · {offered.name}</h5><p>与当前原列目录一致，共 {offered.template.sourceHeaders.length} 列。以下关系尚未应用：</p><ol>{TREND_CSV_COLUMNS.filter(target=>offered.template.mapping[target]!==undefined).map(target=><li key={target}><code>{target}</code><span>→ {offered.template.mapping[target]}</span></li>)}</ol>{offered.template.ignoredSourceHeaders.length?<><p>应用时将明确忽略下列 {offered.template.ignoredSourceHeaders.length} 个当前原列：</p><ul>{offered.template.ignoredSourceHeaders.map(header=><li key={header}><code>{header}</code></li>)}</ul></>:<p>所有当前原列均有字段对应。</p>}<div className="trend-batch-actions"><button type="button" disabled={!active||blocked||busy} onClick={apply}>应用这些对应并明确忽略所列其余列</button><button type="button" disabled={!active||blocked||busy} onClick={()=>setPreview(null)}>保留当前映射，收起预览</button></div><p>应用将使旧准备产物失效；采集器和批次键保留，仍须明确准备全部原行。</p></div>}</section>;
}
