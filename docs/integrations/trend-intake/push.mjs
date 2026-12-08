#!/usr/bin/env node
// Node.js 22+, standard library only. Requires an intake endpoint deployed separately by the caller.
import {open} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

const MAX_BYTES=8_388_608;
const MAX_RECEIPT_BYTES=33_554_432;
const ID=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/;
const HASH=/^[a-f0-9]{64}$(?![\s\S])/;
const SIGNAL=/^signal_[a-f0-9]{64}$(?![\s\S])/;
const ITEM=/^item_[a-f0-9]{64}$(?![\s\S])/;
const STATUSES=['accepted','duplicate','rejected'];
class PushError extends Error{}
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exactKeys=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const count=value=>Number.isInteger(value)&&value>=0&&value<=500;

function timestamp(value){
  if(typeof value!=='string'||value.length>64)return false;
  const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if(!match)return false;
  const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]);
  const leap=year%4===0&&(year%100!==0||year%400===0),days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  return month>=1&&month<=12&&day>=1&&day<=days[month-1]&&Number(match[4])<24&&Number(match[5])<60&&Number(match[6]??0)<60&&Number(match[8]??0)<24&&Number(match[9]??0)<60&&Number.isFinite(Date.parse(value));
}

function argumentsFrom(argv){
  const options={file:null,endpoint:null,commit:false,attempts:3,timeout:30};
  const seen=new Set();
  for(let index=0;index<argv.length;index++){
    const option=argv[index];
    if(option==='--help'){
      process.stdout.write('Usage: node push.mjs --file batch.json --endpoint FULL_HTTP_URL [--commit] [--attempts 1..5] [--timeout SECONDS]\nDefault: dryRun=true, attempts=3, timeout=30s. Endpoint deployment and authentication are separate.\n');
      return null;
    }
    if(!['--file','--endpoint','--commit','--attempts','--timeout'].includes(option)||seen.has(option))throw new PushError('参数无效或重复。');
    seen.add(option);
    if(option==='--commit'){options.commit=true;continue;}
    const value=argv[++index];
    if(!value||value.startsWith('--'))throw new PushError('参数缺少值。');
    if(option==='--file')options.file=value;
    if(option==='--endpoint')options.endpoint=value;
    if(option==='--attempts'){
      if(!/^[1-5]$/.test(value))throw new PushError('attempts 必须为 1..5。');
      options.attempts=Number(value);
    }
    if(option==='--timeout'){
      if(!/^[1-9][0-9]{0,3}$/.test(value))throw new PushError('timeout 必须为 1..3600 秒整数。');
      options.timeout=Number(value);
      if(options.timeout>3600)throw new PushError('timeout 必须为 1..3600 秒整数。');
    }
  }
  if(!options.file||!options.endpoint)throw new PushError('必须指定 --file 与 --endpoint。');
  try{
    const endpoint=new URL(options.endpoint);
    if(!['http:','https:'].includes(endpoint.protocol)||!endpoint.hostname||endpoint.username||endpoint.password||endpoint.hash||options.endpoint.includes('#'))throw new Error();
    options.endpoint=endpoint.href;
  }catch{throw new PushError('endpoint 必须为无内嵌凭据、无 fragment 的完整 HTTP(S) URL。');}
  return options;
}

async function frozenRequest(options){
  let bytes;
  try{
    const file=await open(options.file,'r');
    try{
      // Read only the bounded prefix, even if the file grows after opening.
      const buffer=Buffer.alloc(MAX_BYTES+1);let length=0;
      while(length<buffer.length){const result=await file.read(buffer,length,buffer.length-length,null);if(!result.bytesRead)break;length+=result.bytesRead;}
      if(length>MAX_BYTES)throw new PushError('输入文件超过 8MiB。');
      bytes=buffer.subarray(0,length);
    }finally{await file.close();}
  }catch(error){if(error instanceof PushError)throw error;throw new PushError('无法读取输入文件。');}
  let body;
  try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new PushError('文件必须为合法 UTF-8 JSON，可带单个 BOM。');}
  if(!object(body)||Object.keys(body).some(key=>!['schema','collectorId','idempotencyKey','dryRun','items'].includes(key))||body.schema!=='camery.trend-signal/v1'||typeof body.collectorId!=='string'||!ID.test(body.collectorId)||typeof body.idempotencyKey!=='string'||!ID.test(body.idempotencyKey)||!Array.isArray(body.items)||body.items.length<1||body.items.length>500||(Object.hasOwn(body,'dryRun')&&typeof body.dryRun!=='boolean'))throw new PushError('批次信封或 1..500 条 items 不符合协议。');
  // Never remove rejected rows, change the key, or reserialize between attempts: outcomes can be unknown after disconnects.
  body.dryRun=!options.commit;
  let frozen;
  try{frozen=Buffer.from(JSON.stringify(body),'utf8');}catch{throw new PushError('无法冻结提交内容。');}
  if(frozen.length>MAX_BYTES)throw new PushError('序列化请求超过 8MiB。');
  return {bytes:frozen,collectorId:body.collectorId,idempotencyKey:body.idempotencyKey,dryRun:body.dryRun,length:body.items.length};
}

function checkedReceipt(value,request){
  if(!exactKeys(value,['schema','tenantId','collectorId','idempotencyKey','requestHash','receivedAt','dryRun','replayed','counts','items'])||value.schema!=='camery.trend-intake-receipt/v1'||typeof value.tenantId!=='string'||!ID.test(value.tenantId)||value.collectorId!==request.collectorId||value.idempotencyKey!==request.idempotencyKey||value.dryRun!==request.dryRun||typeof value.replayed!=='boolean'||typeof value.requestHash!=='string'||!HASH.test(value.requestHash)||!timestamp(value.receivedAt)||!exactKeys(value.counts,STATUSES)||!STATUSES.every(status=>count(value.counts[status]))||!Array.isArray(value.items)||value.items.length!==request.length)return false;
  const counts={accepted:0,duplicate:0,rejected:0};
  for(const [index,item] of value.items.entries()){
    if(!exactKeys(item,['index','status','signalId','itemId','reasons'])||!Number.isInteger(item.index)||item.index!==index||!STATUSES.includes(item.status)||!Array.isArray(item.reasons))return false;
    if(item.status==='rejected'){
      if(item.signalId!==null||item.itemId!==null||item.reasons.length<1||item.reasons.length>32)return false;
      for(const reason of item.reasons)if(!exactKeys(reason,['path','code','message'])||typeof reason.path!=='string'||reason.path.length>1000||!['INVALID_FIELD','PLATFORM_NOT_ALLOWED','IDENTITY_CONFLICT'].includes(reason.code)||typeof reason.message!=='string'||reason.message.length<1||reason.message.length>300)return false;
    }else if(typeof item.signalId!=='string'||!SIGNAL.test(item.signalId)||typeof item.itemId!=='string'||!ITEM.test(item.itemId)||item.reasons.length!==0)return false;
    counts[item.status]++;
  }
  return STATUSES.every(status=>counts[status]===value.counts[status]);
}

async function receiptBody(response){
  const chunks=[];let length=0;
  if(!response.body)throw new Error();
  for await(const chunk of response.body){length+=chunk.byteLength;if(length>MAX_RECEIPT_BYTES)throw new Error();chunks.push(chunk);}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,length)));
}

async function send(options,request){
  const headers={'Content-Type':'application/json','Accept':'application/json'};
  const token=process.env.CAMERY_INTAKE_TOKEN;
  if(token){if(/[\r\n\0]/.test(token))throw new PushError('环境令牌格式无效。');headers.Authorization=`Bearer ${token}`;}
  for(let attempt=1;attempt<=options.attempts;attempt++){
    let retry=false;
    try{
      const response=await fetch(options.endpoint,{method:'POST',headers,body:request.bytes,redirect:'manual',signal:AbortSignal.timeout(options.timeout*1000)});
      if(response.status===408||response.status===429||(response.status>=500&&response.status<=599)){await response.body?.cancel();retry=true;}
      else if(response.status<200||response.status>=300){await response.body?.cancel();throw new PushError(`HTTP ${response.status}；未取得可确认回执，停止自动重试。`);}
      else{
        const receipt=await receiptBody(response);
        if(!checkedReceipt(receipt,request))retry=true;
        else{process.stdout.write(`${JSON.stringify(receipt)}\n`);return receipt.counts.rejected?2:0;}
      }
    }catch(error){if(error instanceof PushError)throw error;retry=true;}
    if(retry&&attempt<options.attempts){process.stderr.write(`第 ${attempt} 次未取得可确认回执；退避后使用相同请求重试。\n`);await delay(Math.min(8000,1000*2**(attempt-1)));}
  }
  throw new PushError('重试耗尽，提交结果无法确认。');
}

try{
  const options=argumentsFrom(process.argv.slice(2));
  if(options)process.exitCode=await send(options,await frozenRequest(options));
}catch(error){
  process.stderr.write(`${error instanceof PushError?error.message:'提交失败。'} 保留原文件及原幂等键，后续以相同内容重放；不要丢弃已接受行。\n`);
  process.exitCode=1;
}
