import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {captureTrendCsvMapping,TREND_CSV_SOURCE_COLUMN_LIMIT,type TrendCsvMapping} from '@camery/ir/trend-intake-files';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const TREND_CSV_MAPPING_TEMPLATE_BYTES=1_048_576;
const Header=z.string().min(1).max(512).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const Headers=z.array(Header).max(TREND_CSV_SOURCE_COLUMN_LIMIT).refine(value=>new Set(value).size===value.length);
const Template=z.strictObject({schema:z.literal('camery.trend-csv-mapping/local-v1'),sourceHeaders:Headers.refine(value=>value.length>0),mapping:z.record(z.string(),Header),ignoredSourceHeaders:Headers});
export type TrendCsvMappingTemplate=z.infer<typeof Template>;
export class TrendCsvMappingTemplateError extends Error{
  override readonly name='TrendCsvMappingTemplateError';
  constructor(readonly code:'FILE_LIMIT'|'INVALID_FILE'){super(`Local trend CSV mapping failed (${code})`);}
}
function capture(input:unknown):TrendCsvMappingTemplate{
  try{
    const value=Template.parse(snapshotJson(input,TREND_CSV_MAPPING_TEMPLATE_BYTES,256));
    const mapping=captureTrendCsvMapping(value.sourceHeaders,value.mapping),used=Object.values(mapping),ignored=value.sourceHeaders.filter(header=>!used.includes(header));
    if(ignored.length!==value.ignoredSourceHeaders.length||ignored.some(header=>!value.ignoredSourceHeaders.includes(header)))throw new Error('Ignored source directory');
    freezeScreenplayPreparation(value);return value;
  }catch(problem){throw new TrendCsvMappingTemplateError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'FILE_LIMIT':'INVALID_FILE');}
}
export function createTrendCsvMappingTemplate(headers:readonly string[],mapping:TrendCsvMapping,ignored:readonly string[]):TrendCsvMappingTemplate{
  return capture({schema:'camery.trend-csv-mapping/local-v1',sourceHeaders:[...headers],mapping,ignoredSourceHeaders:[...ignored]});
}
export function readTrendCsvMappingTemplate(bytes:Uint8Array):TrendCsvMappingTemplate{
  if(bytes.byteLength>TREND_CSV_MAPPING_TEMPLATE_BYTES)throw new TrendCsvMappingTemplateError('FILE_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new TrendCsvMappingTemplateError('INVALID_FILE');}
  return capture(input);
}
/** Source column order can change; exact names, complete membership and explicit omissions must remain the same. */
export function trendCsvMappingTemplateMatches(template:TrendCsvMappingTemplate,headers:readonly string[]):boolean{
  return template.sourceHeaders.length===headers.length&&new Set(headers).size===headers.length&&template.sourceHeaders.every(header=>headers.includes(header));
}
export function trendCsvMappingTemplateBlob(template:TrendCsvMappingTemplate):Blob{
  const value=capture(template),blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'});
  if(blob.size>TREND_CSV_MAPPING_TEMPLATE_BYTES)throw new TrendCsvMappingTemplateError('FILE_LIMIT');return blob;
}
