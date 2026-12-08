import {createHash} from 'node:crypto';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {TREND_INTAKE_BYTES} from '@camery/ir/trend-intake';
import {IntakeError} from './contracts.js';

export function intakeSnapshot(input:unknown):unknown{try{return snapshotJson(input,TREND_INTAKE_BYTES,262144);}catch(error){throw new IntakeError(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT','data boundary');}}
/** Stable hashes share one own-data boundary across HTTP, MCP and file adapters; array order remains meaningful. */
export function intakeDigest(input:unknown):string{
  const captured=intakeSnapshot(input),text=JSON.stringify(captured,(_key:string,value:unknown)=>value!==null&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).sort(([left],[right])=>left<right?-1:left>right?1:0)):value);
  return createHash('sha256').update(text).digest('hex');
}
export function normalizeTrendUrl(input:string):string{
  const url=new URL(input);url.hash='';for(const name of Array.from(url.searchParams.keys()))if(/^utm_(?:source|medium|campaign|term|content|id|source_platform|creative_format|marketing_tactic)$/.test(name))url.searchParams.delete(name);
  return url.href;
}
/** Preserve supplied submillisecond digits while unifying offsets; Date alone would silently merge distinct source times. */
export function normalizeTrendTimestamp(input:string):string{
  const fraction=/\.([0-9]+)/.exec(input)?.[1]?.replace(/0+$/,'')??'';
  return `${new Date(input).toISOString().slice(0,19)}${fraction?'.'+fraction:''}Z`;
}
