import {useEffect,useRef,useState,type ReactNode} from 'react';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {TrendSignalInputSchema,TREND_INTAKE_BYTES,TREND_INTAKE_BATCH_LIMIT,type TrendIntakeEnvelope} from '@camery/ir/trend-intake';
import {captureTrendCsvMapping,TrendCsvMetadataSchema,TREND_CSV_COLUMNS,TREND_CSV_REQUIRED_COLUMNS,TREND_CSV_SOURCE_COLUMN_LIMIT,TrendIntakeFileError,parseTrendJsonFile,parseMappedTrendCsvFile,trendCsvHeaders,type TrendCsvColumn,type TrendCsvMapping} from '@camery/ir/trend-intake-files';
import {TrendCsvMappingTemplatePane,type TrendCsvMappingSource} from './TrendCsvMappingTemplatePane.js';
import {trendCsvMappingTemplateMatches,type TrendCsvMappingTemplate} from './trend-csv-mapping-template.js';
import './trend-batch-prepare-styles.css';

interface Props{active:boolean}
type Format='json'|'csv';
interface SourceFile{name:string;format:Format;text:string;headers:readonly string[]}
interface SourceMetadata{collectorId:string;idempotencyKey:string;dryRun:boolean}
interface FieldIssue{path:string;message:string}
interface LocalRow{index:number;raw:unknown;conforms:boolean;issues:FieldIssue[];issueCount:number}
interface Prepared{revision:number;envelope:TrendIntakeEnvelope;json:string;byteLength:number;rows:LocalRow[];originalDryRun:boolean;format:Format}
const targetLabels:Record<TrendCsvColumn,string>={platform:'平台',external_id:'外部条目标识',url:'原来源 URL',collected_at:'采集时间',published_at:'发布时间',title:'标题',summary:'摘要',quote:'短引用',rank_position:'排名（正整数）',rank_list:'榜单',rank_period:'榜单周期',rank_scope:'榜单统计范围',metrics:'指标 JSON',tags:'标签 JSON',screenshot_urls:'截图 URL 数组 JSON'};
const requiredColumns:readonly TrendCsvColumn[]=TREND_CSV_REQUIRED_COLUMNS;
function object(value:unknown):Record<string,unknown>|null{return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;}
function Rows({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){return <dl className="trend-batch-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;}
function FullJson({value,label}:{value:unknown;label:string}){const [open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label} · 按需展开全部内容</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function FullText({text,label}:{text:string;label:string}){const [open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label} · 按需展开完整原文</summary>{open&&<pre>{text}</pre>}</details>;}
function errorMessage(problem:unknown):string{
  if(problem instanceof TrendIntakeFileError){
    if(problem.code==='INPUT_LIMIT')return problem.operation.includes('rows')?`CSV 非空数据行最多 ${TREND_INTAKE_BATCH_LIMIT} 行；没有丢弃多出的行。`:`文件或完整导出超过 8 MiB，或源列超过 ${TREND_CSV_SOURCE_COLUMN_LIMIT} 列；请在原文件分批修正，没有生成截断文件。`;
    if(problem.operation.includes('quoting'))return 'CSV 引号结构无法可靠识别，请修正原文件；未猜测拆行或跳过其他行。';
    if(problem.operation.includes('header'))return `CSV 原列名须唯一、非空、每列最多 512 个 UTF-16 单元，原列最多 ${TREND_CSV_SOURCE_COLUMN_LIMIT} 列。`;
    if(problem.operation.includes('mapping'))return '请完整映射五个必填字段，且只选择真实原列；同一原列不可重复使用。';
    if(problem.operation.includes('metadata'))return '请明确填写有效 collectorId 与 idempotencyKey；不生成或替换批次键。';
    return '源内容须为有效 UTF-8，JSON 批次格式或 CSV 数据结构须符合协议；请修正原文后明确重新准备。';
  }
  if(problem instanceof JsonBoundaryError)return problem.code==='INPUT_LIMIT'?'包含全部原项与批次信息的完整 JSON 超过 8 MiB；请在源文件分批，不静默删行。':'原 JSON 结构无法完整准备；请修正源文件中的深层或不支持的数据，不会丢字段继续导出。';
  return '文件读取或本地准备未完成，请保留原文件并重新选择；没有生成或提交结果。';
}
function fieldMessage(path:readonly PropertyKey[],code:string):string{
  const first=String(path[0]??'');
  if(path.includes('value'))return '指标 value 须保留十进制字符串，最多 128 字符，小数部分最多 12 位。';
  if(first==='title'||first==='summary'||first==='quote')return `${first} 须为${first==='quote'?'可为空的':'非空'}完整文字，最多 ${first==='title'?200:first==='summary'?500:100} 个 Unicode 字符。`;
  if(first==='collectedAt'||first==='publishedAt')return '时间须为真实、带时区的 ISO 日期时间；publishedAt 可为 null。';
  if(first==='url'||first==='screenshots')return '来源须为无内嵌账号 / 密码的 http(s) URL；screenshots 最多 4 个。';
  if(first==='rank')return 'rank 可为 null；有排名时须为正安全整数，并完整提供 list、period、scope。';
  if(first==='metrics'&&code==='custom')return '同条目指标的 name、unit、window、kind 组合不得重复。';
  if(first==='metrics')return '指标须为最多 32 项的对象数组，保留 name、十进制字符串 value、unit、window 和原 kind。';
  if(first==='tags')return 'tags 须为最多 32 项的非空文字数组，每项最多 100 个 Unicode 字符。';
  if(first==='platform')return 'platform 须为有效协议标识；真实平台授权由宿主另行判断。';
  if(code==='unrecognized_keys')return '含协议外字段；原项仍完整保留，请明确修正。';
  if(code==='invalid_type')return path.length?'字段类型或必填内容需修正。':'条目须为协议对象；原坏行或 null 仍保留此索引。';
  if(code==='too_big')return '字段长度、数值或数组数量超过协议上限。';
  if(code==='too_small')return '必填内容为空，或数值 / 数量不符合要求。';
  return '字段格式、文字或统计口径需修正，请对照原项检查。';
}
function inspectRow(raw:unknown,index:number):LocalRow{
  const parsed=TrendSignalInputSchema.safeParse(raw);if(parsed.success)return {index,raw,conforms:true,issues:[],issueCount:0};
  return {index,raw,conforms:false,issueCount:parsed.error.issues.length,issues:parsed.error.issues.slice(0,32).map(issue=>({path:issue.path.length?'/'+issue.path.map(part=>String(part).replace(/~/g,'~0').replace(/\//g,'~1')).join('/'):'/',message:fieldMessage(issue.path,issue.code)}))};
}

/** Entirely local preparation. No API client, permission lookup, upload or receipt generation is involved. */
export function TrendBatchPreparePane({active}:Props){
  const [format,setFormat]=useState<Format>('json'),[source,setSource]=useState<SourceFile|null>(null),[sourceMetadata,setSourceMetadata]=useState<SourceMetadata|null>(null),[collectorId,setCollectorId]=useState(''),[idempotencyKey,setIdempotencyKey]=useState(''),[mapping,setMapping]=useState<TrendCsvMapping>({}),[appliedMapping,setAppliedMapping]=useState<TrendCsvMapping|null>(null),[ignoreUnused,setIgnoreUnused]=useState(false),[prepared,setPrepared]=useState<Prepared|null>(null),[page,setPage]=useState(0),[loading,setLoading]=useState(false),[pendingFile,setPendingFile]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),visible=useRef(active),reader=useRef<FileReader|null>(null),operation=useRef(0),revision=useRef(0),preparedRef=useRef<Prepared|null>(null),sourceRef=useRef<SourceFile|null>(source);
  sourceRef.current=source;
  visible.current=active;
  const cancelRead=()=>{operation.current++;reader.current?.abort();reader.current=null;if(alive.current){setLoading(false);setPendingFile('');}};
  const invalidate=()=>{cancelRead();revision.current++;preparedRef.current=null;setPrepared(null);setPage(0);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current++;reader.current?.abort();reader.current=null;};},[]);
  useEffect(()=>{if(!active)cancelRead();},[active]);
  const clear=()=>{invalidate();sourceRef.current=null;setSource(null);setSourceMetadata(null);setCollectorId('');setIdempotencyKey('');setMapping({});setAppliedMapping(null);setIgnoreUnused(false);setError('');setNotice('本地内容已清空。没有修改原文件或外部记录。');};
  const changeFormat=(next:Format)=>{clear();setFormat(next);setNotice('格式已切换，请重新选择原文件。');};
  const openFile=async(file:File):Promise<void>=>{
    if(!visible.current||!alive.current)return;invalidate();const ticket=operation.current,requestedFormat=format;setLoading(true);setPendingFile(file.name);setError('');setNotice('');
    let currentReader:FileReader|null=null;
    const current=()=>alive.current&&visible.current&&operation.current===ticket;
    try{
      if(file.size<1||file.size>TREND_INTAKE_BYTES)throw new TrendIntakeFileError(file.size>TREND_INTAKE_BYTES?'INPUT_LIMIT':'INVALID_FILE','local file');
      currentReader=new FileReader();reader.current=currentReader;
      const bytes=await new Promise<ArrayBuffer>((resolve,reject)=>{const task=currentReader!;task.onload=()=>task.result instanceof ArrayBuffer?resolve(task.result):reject(new Error('read'));task.onerror=()=>reject(new Error('read'));task.onabort=()=>reject(new Error('cancelled'));task.readAsArrayBuffer(file);});
      if(!current())return;if(bytes.byteLength>TREND_INTAKE_BYTES)throw new TrendIntakeFileError('INPUT_LIMIT','local file');
      let text:string;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{throw new TrendIntakeFileError('INVALID_FILE','UTF8 file');}
      const headers=requestedFormat==='csv'?trendCsvHeaders(new Uint8Array(bytes)):[];
      let original:SourceMetadata|null=null,jsonNeedsCorrection=false;
      if(requestedFormat==='json'){try{const value=parseTrendJsonFile(new Uint8Array(bytes));original={collectorId:value.collectorId,idempotencyKey:value.idempotencyKey,dryRun:value.dryRun};}catch(problem){if(problem instanceof TrendIntakeFileError&&problem.code==='INVALID_FILE')jsonNeedsCorrection=true;else throw problem;}}
      if(!current())return;
      const defaults:TrendCsvMapping={};for(const target of TREND_CSV_COLUMNS)if(headers.includes(target))defaults[target]=target;
      const opened={name:file.name,format:requestedFormat,text,headers};sourceRef.current=opened;setSource(opened);setSourceMetadata(original);setMapping(defaults);setAppliedMapping(null);setIgnoreUnused(false);setCollectorId('');setIdempotencyKey('');
      setNotice(jsonNeedsCorrection?'已打开原 JSON 文本；批次格式尚需修正，可编辑后明确重新准备。':requestedFormat==='csv'?'已读取原列。相同名称仅预填映射，仍需明确应用。':'已读取原批次信息。条目保留原样和原顺序，仍需明确准备。');
    }catch(problem){if(current())setError(errorMessage(problem));}
    finally{if(reader.current===currentReader)reader.current=null;if(current()){setLoading(false);setPendingFile('');}}
  };
  const usedSources=Object.values(mapping).filter((value):value is string=>typeof value==='string'&&value.length>0),unused=source?.format==='csv'?source.headers.filter(header=>!usedSources.includes(header)):[];
  const mappingProblem=!source||source.format!=='csv'?'尚未打开 CSV。':requiredColumns.some(target=>!mapping[target])?'请先映射 platform、url、collected_at、title、summary 五个必填字段。':usedSources.some(value=>!source.headers.includes(value))?'映射必须来自当前文件的真实原列。':new Set(usedSources).size!==usedSources.length?'同一原列只能映射到一个目标字段。':'';
  const csvMetadata=TrendCsvMetadataSchema.safeParse({collectorId,idempotencyKey,dryRun:true});
  const changeMapping=(target:TrendCsvColumn,actual:string)=>{invalidate();setAppliedMapping(null);setIgnoreUnused(false);setError('');setNotice('映射已改变，旧准备文件已失效；请重新明确应用。');setMapping(before=>{const next={...before};if(actual)next[target]=actual;else delete next[target];return next;});};
  const applyMapping=()=>{if(!visible.current||loading||!source||source.format!=='csv'||mappingProblem||unused.length>0&&!ignoreUnused)return;invalidate();setAppliedMapping({...mapping});setError('');setNotice(`映射已明确应用；${unused.length?`已明确忽略 ${unused.length} 个未用原列。`:'所有原列均已映射。'}填写原采集器与批次键后再准备。`);};
  const applyMappingTemplate=(template:TrendCsvMappingTemplate,expectedSource:TrendCsvMappingSource,expectedRevision:number):boolean=>{
    const actual=sourceRef.current;
    if(!alive.current||!visible.current||loading||reader.current!==null||!actual||actual!==expectedSource||actual.format!=='csv'||revision.current!==expectedRevision)return false;
    try{
      if(!trendCsvMappingTemplateMatches(template,actual.headers))return false;
      const next=captureTrendCsvMapping(actual.headers,template.mapping);
      invalidate();setMapping({...next});setAppliedMapping({...next});setIgnoreUnused(template.ignoredSourceHeaders.length>0);setError('');
      setNotice('模板中的字段对应与所列忽略原列已明确应用；采集器和批次键保持，旧准备产物已清除，请明确重新准备全部原行。');return true;
    }catch{return false;}
  };
  const prepare=()=>{
    if(!visible.current||loading||!source)return;invalidate();setError('');setNotice('');
    try{
      let input:TrendIntakeEnvelope;
      if(source.format==='json')input=parseTrendJsonFile(source.text);
      else{if(!appliedMapping||mappingProblem||!csvMetadata.success)throw new TrendIntakeFileError('INVALID_FILE','CSV metadata or mapping');input=parseMappedTrendCsvFile(source.text,csvMetadata.data,appliedMapping);}
      const envelope=snapshotJson({...input,dryRun:true},TREND_INTAKE_BYTES,262144),json=JSON.stringify(envelope),bytes=new TextEncoder().encode(json);
      if(bytes.byteLength>TREND_INTAKE_BYTES)throw new TrendIntakeFileError('INPUT_LIMIT','complete export');
      const value:Prepared={revision:revision.current,envelope,json,byteLength:bytes.byteLength,rows:envelope.items.map(inspectRow),originalDryRun:input.dryRun,format:source.format};preparedRef.current=value;setPrepared(value);setSourceMetadata({collectorId:input.collectorId,idempotencyKey:input.idempotencyKey,dryRun:input.dryRun});
      setNotice('本地准备已完成，所有原项与索引均保留。文件仅用于 dry-run，尚无任何服务端接收结果。');
    }catch(problem){setError(errorMessage(problem));}
  };
  const download=()=>{const value=preparedRef.current;if(!visible.current||!value||value.revision!==revision.current)return;try{const bytes=new TextEncoder().encode(value.json);if(bytes.byteLength!==value.byteLength||bytes.byteLength>TREND_INTAKE_BYTES)throw new TrendIntakeFileError('INPUT_LIMIT','complete export');const url=URL.createObjectURL(new Blob([bytes],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='trend-intake-dry-run.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}setNotice('全部原项的 dry-run JSON 已交给浏览器下载；没有上传、提交或改动原文件。');}catch(problem){setError(errorMessage(problem));}};
  const ready=prepared?.revision===revision.current?prepared:null,conforms=ready?.rows.filter(row=>row.conforms).length??0,canPrepare=!!source&&!loading&&(source.format==='json'||appliedMapping!==null&&!mappingProblem&&csvMetadata.success);
  return <section className="trend-batch-prepare" aria-label="本地热点批次准备"><header className="trend-batch-heading"><div><p>LOCAL PREPARATION / DRY RUN FILE</p><h2>对齐来源字段，保留原批次。</h2><span>只在当前浏览器准备 JSON / CSV，文件最多 8 MiB、最多 {TREND_INTAKE_BATCH_LIMIT} 项；不上传或提交。</span></div><button type="button" disabled={!active} onClick={clear}>明确清空本地内容</button></header>
    {error&&<p className="trend-batch-error" role="alert">{error}</p>}{notice&&<p className="trend-batch-notice" role="status">{notice}</p>}
    <div className="trend-batch-files"><label>原文件格式<select value={format} disabled={!active} onChange={event=>changeFormat(event.target.value as Format)}><option value="json">JSON 原批次</option><option value="csv">CSV 原表格</option></select></label><label>选择本地 UTF-8 文件<input type="file" accept={format==='json'?'.json,application/json':'.csv,text/csv'} disabled={!active||loading} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void openFile(file);}}/></label><span>{loading?`正在读取 ${pendingFile}…`:source?`已打开 ${source.name}`:'尚未选择文件'}</span></div>
    <p className="trend-batch-caption">草稿只保存在当前窗口内存；同工作区切换页签会保留已完成的草稿，隐藏时停止未完成读取。更换项目 / 身份或关闭窗口可能清空，未自动写入浏览器存储。</p>
    {source?<><section className="trend-batch-source"><h3>原文件 · {source.name}</h3>{source.format==='json'?<><Rows rows={sourceMetadata?[
      ['原 collectorId',sourceMetadata.collectorId],['原 idempotencyKey',sourceMetadata.idempotencyKey],['原 dryRun',String(sourceMetadata.dryRun)],
    ]:[['原批次信息','原文已变化或格式需修正，请明确重新准备后读取原标识。']]}/><label className="trend-batch-json-editor">完整原 JSON 文本<textarea value={source.text} maxLength={TREND_INTAKE_BYTES} disabled={!active||loading} spellCheck={false} onChange={event=>{invalidate();setSource({...source,text:event.target.value});setSourceMetadata(null);setError('');setNotice('原 JSON 已改变，旧准备与导出已失效；请明确重新准备。');}}/></label><p className="trend-batch-caption">直接编辑原批次的 collectorId、idempotencyKey 或 items 后须重新准备。不会生成新的键，也不会用字段提示中的默认值改写原 items。</p></>:<><div className="trend-batch-original-columns"><h4>完整原列名 · {source.headers.length} 列</h4><ol>{source.headers.map((header,index)=><li key={header}><span>{index+1}</span><code>{header}</code></li>)}</ol></div><div className="trend-batch-csv-meta"><label>原采集器 collectorId<input value={collectorId} maxLength={128} disabled={!active||loading} onChange={event=>{invalidate();setCollectorId(event.target.value);setError('');setNotice('批次信息已改变，请明确重新准备。');}}/></label><label>明确的原批次键 idempotencyKey<input value={idempotencyKey} maxLength={128} disabled={!active||loading} onChange={event=>{invalidate();setIdempotencyKey(event.target.value);setError('');setNotice('批次键已改变，旧准备与导出已失效。');}}/></label></div><p className="trend-batch-caption">两项必须明确填写，无自动键。CSV 空 quote / tags / metrics 等按共享文件协议处理；不齐列或其他坏行保留原数据项目索引，不能可靠构成对象的行保留为 null。</p><h4>目标字段 → 真实原列</h4><div className="trend-batch-mapping">{TREND_CSV_COLUMNS.map(target=><label key={target}><span>{targetLabels[target]} {requiredColumns.includes(target)&&<strong>必填</strong>}</span><code>{target}</code><select value={mapping[target]??''} disabled={!active||loading} onChange={event=>changeMapping(target,event.target.value)}><option value="">{requiredColumns.includes(target)?'请选择真实原列':'不映射此可选字段'}</option>{source.headers.map(header=><option key={header} value={header} disabled={mapping[target]!==header&&usedSources.includes(header)}>{header}</option>)}</select></label>)}</div>{mappingProblem&&<p className="trend-batch-warning">{mappingProblem}</p>}{unused.length>0&&<div className="trend-batch-unused"><p>下列 {unused.length} 个原列未使用，只有明确忽略后才能应用映射：</p><ul>{unused.map(header=><li key={header}><code>{header}</code></li>)}</ul><label><input type="checkbox" checked={ignoreUnused} disabled={!active||loading} onChange={event=>{invalidate();setAppliedMapping(null);setIgnoreUnused(event.target.checked);}}/>我明确忽略以上未映射原列。</label></div>}<div className="trend-batch-actions"><button type="button" disabled={!active||loading||!!mappingProblem||unused.length>0&&!ignoreUnused} onClick={applyMapping}>明确应用当前映射</button><span>{appliedMapping?'映射已应用；更改映射需重新应用。':'相同列名只作预填，尚未应用映射。'}</span></div><TrendCsvMappingTemplatePane source={source} mapping={appliedMapping} ignoredSourceHeaders={source.headers.filter(header=>!Object.values(appliedMapping??{}).includes(header))} active={active} blocked={loading} revision={revision.current} getRevision={()=>revision.current} getCurrentSource={()=>sourceRef.current} onApply={applyMappingTemplate}/><FullText text={source.text} label="完整原 CSV 文本（含引号与换行）"/></>}
      <div className="trend-batch-prepare-action"><button type="button" disabled={!active||!canPrepare} onClick={prepare}>明确准备完整 dry-run 批次</button>{source.format==='csv'&&!csvMetadata.success&&<span>填写符合协议 ID 格式的采集器与批次键后才可准备。</span>}</div></section>
      {ready&&<section className="trend-batch-result"><header><div><p>LOCAL FIELD HINTS / ORIGINAL ORDER</p><h3>准备产物 · dryRun: true</h3></div><button type="button" disabled={!active||loading} onClick={download}>下载完整 dry-run JSON</button></header><Rows rows={[
        ['最终 collectorId',ready.envelope.collectorId],['最终 idempotencyKey',ready.envelope.idempotencyKey],['最终 dryRun',String(ready.envelope.dryRun)],['全部原项 / 精确 UTF-8 bytes',`${ready.envelope.items.length} / ${ready.byteLength.toLocaleString()}`],
      ]}/>{!ready.originalDryRun&&<p className="trend-batch-warning">原 JSON 的 dryRun 为 false，或省略时采用协议默认 false；本页导出已明确改为 true。这份准备文件不代表正式重放，原文件和原批次键仍应自行保留。</p>}<div className="trend-batch-totals"><div><strong>{conforms}</strong><span>本地字段符合</span></div><div><strong>{ready.rows.length-conforms}</strong><span>需修正</span></div><div><strong>{ready.rows.length}</strong><span>全部原项，顺序未改</span></div></div><p className="trend-batch-caption">这些是本地字段提示，不是服务端接收回执。不检查平台授权、库内重复或真实接收结果。即使包含需修正项，也可完整导出 dry-run 供受信宿主逐条处理；没有静默删行。</p><ol className="trend-batch-directory">{ready.rows.slice(page*25,(page+1)*25).map(row=>{const value=object(row.raw);return <li key={row.index}><header><span>原 items index {row.index}</span><strong>{row.conforms?'本地字段符合':'需修正'}</strong></header><h4>{typeof value?.['title']==='string'?value['title']:'原标题缺失或类型需修正'}</h4><Rows rows={[
        ['原平台 / URL',<>{typeof value?.['platform']==='string'?value['platform']:'原平台需修正'}<br/><code>{typeof value?.['url']==='string'?value['url']:'原 URL 需修正'}</code></>],
      ]}/>{typeof value?.['summary']==='string'&&<p className="trend-batch-original-text">{value['summary']}</p>}{row.issues.length>0&&<ul className="trend-batch-issues">{row.issues.map((issue,index)=><li key={index}><code>{issue.path}</code><span>{issue.message}</span></li>)}</ul>}{row.issueCount>32&&<p className="trend-batch-caption">本项共有 {row.issueCount} 条字段提示，这里显示前 32 条；原项 JSON 仍完整保留。</p>}<FullJson value={row.raw} label={`原 items[${row.index}] 完整 JSON`}/></li>;})}</ol><nav className="trend-batch-pagination" aria-label="完整本地批次目录分页"><button type="button" disabled={!active||page===0} onClick={()=>setPage(index=>Math.max(0,index-1))}>上一页</button><span>第 {page+1} / {Math.max(1,Math.ceil(ready.rows.length/25))} 页 · 每页最多 25 个原项</span><button type="button" disabled={!active||(page+1)*25>=ready.rows.length} onClick={()=>setPage(index=>index+1)}>下一页</button></nav><FullText text={ready.json} label="最终导出 JSON 完整文本（与下载字节一致）"/></section>}
    </>:<div className="trend-batch-empty"><h3>从原文件开始准备</h3><p>JSON 读取原批次标识，CSV 先明确列映射和批次信息。不会上传文件、生成接收回执或代替宿主判断。</p></div>}
  </section>;
}
