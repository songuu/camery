import {z} from 'zod';
import {IntakeIdSchema,TREND_INTAKE_BATCH_LIMIT,TREND_INTAKE_BYTES,TREND_SIGNAL_PROTOCOL,TrendIntakeEnvelopeSchema,type TrendIntakeEnvelope} from './trend-intake';

export type TrendIntakeFile=Uint8Array|string;
export const TrendCsvMetadataSchema=z.strictObject({collectorId:IntakeIdSchema,idempotencyKey:IntakeIdSchema,dryRun:z.boolean().optional()});
export type TrendCsvMetadata=z.infer<typeof TrendCsvMetadataSchema>;
export const TREND_CSV_COLUMNS=['platform','external_id','url','collected_at','published_at','title','summary','quote','rank_position','rank_list','rank_period','rank_scope','metrics','tags','screenshot_urls'] as const;
export type TrendCsvColumn=typeof TREND_CSV_COLUMNS[number];
export type TrendCsvMapping=Partial<Record<TrendCsvColumn,string>>;
export const TREND_CSV_SOURCE_COLUMN_LIMIT=128;
export const TREND_CSV_REQUIRED_COLUMNS=['platform','url','collected_at','title','summary'] as const;
export class TrendIntakeFileError extends Error{
  override readonly name='TrendIntakeFileError';
  constructor(readonly code:'INVALID_FILE'|'INPUT_LIMIT',readonly operation:string){super(`Trend intake ${operation} failed (${code})`);}
}

function fileText(input:TrendIntakeFile,operation:string):string{
  try{
    let text:string;
    if(typeof input==='string'){
      if(input.length>TREND_INTAKE_BYTES)throw new TrendIntakeFileError('INPUT_LIMIT',operation);
      if(!input.isWellFormed())throw new TrendIntakeFileError('INVALID_FILE',operation);
      if(new TextEncoder().encode(input).byteLength>TREND_INTAKE_BYTES)throw new TrendIntakeFileError('INPUT_LIMIT',operation);
      text=input;
    }else if(input instanceof Uint8Array){
      if(input.byteLength>TREND_INTAKE_BYTES)throw new TrendIntakeFileError('INPUT_LIMIT',operation);
      text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);
    }else throw new TrendIntakeFileError('INVALID_FILE',operation);
    return text.startsWith('\uFEFF')?text.slice(1):text;
  }catch(error){if(error instanceof TrendIntakeFileError)throw error;throw new TrendIntakeFileError('INVALID_FILE',operation);}
}
function envelope(value:unknown,operation:string):TrendIntakeEnvelope{const parsed=TrendIntakeEnvelopeSchema.safeParse(value);if(!parsed.success)throw new TrendIntakeFileError('INVALID_FILE',operation);return parsed.data;}

/** Keep invalid observations in their original positions for the receiver's per-item accounting. */
export function parseTrendJsonFile(input:TrendIntakeFile):TrendIntakeEnvelope{
  const text=fileText(input,'JSON file');let value:unknown;
  try{value=JSON.parse(text);}catch{throw new TrendIntakeFileError('INVALID_FILE','JSON file');}
  return envelope(value,'JSON envelope');
}

/** A closed quote accepts only a separator or EOF; guessing recovery would shift later observation indexes. */
function csvRows(text:string):string[][]{
  const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false,started=false;
  const finishCell=()=>{row.push(cell);cell='';closed=false;started=false;};
  const finishRow=()=>{finishCell();if(!(row.length===1&&row[0]!.trim()===''))rows.push(row);row=[];if(rows.length>TREND_INTAKE_BATCH_LIMIT+1)throw new TrendIntakeFileError('INPUT_LIMIT','CSV rows');};
  for(let index=0;index<text.length;index++){
    const character=text[index]!;
    if(quoted){if(character==='"'){if(text[index+1]==='"'){cell+='"';index++;}else{quoted=false;closed=true;}}else cell+=character;continue;}
    if(character===','){finishCell();continue;}
    if(character==='\r'||character==='\n'){if(character==='\r'&&text[index+1]==='\n')index++;finishRow();continue;}
    if(closed)throw new TrendIntakeFileError('INVALID_FILE','CSV quoting');
    if(character==='"'){if(started)throw new TrendIntakeFileError('INVALID_FILE','CSV quoting');quoted=true;started=true;}else{cell+=character;started=true;}
  }
  if(quoted)throw new TrendIntakeFileError('INVALID_FILE','CSV quoting');
  if(started||closed||cell.length>0||row.length>0)finishRow();return rows;
}
function csvJson(value:string|undefined,fallback:unknown):unknown{if(value===undefined||value==='')return fallback;try{return JSON.parse(value) as unknown;}catch{return value;}}
function csvItem(headers:readonly string[],values:readonly string[]):unknown{
  if(values.length!==headers.length)return null;
  const fields=Object.fromEntries(headers.map((header,index)=>[header,values[index]!])),position=fields['rank_position'];
  const noRank=[position,fields['rank_list'],fields['rank_period'],fields['rank_scope']].every(value=>value===undefined||value===''||value==='null');
  const rank=noRank?null:{position:position!==undefined&&/^[1-9][0-9]*$(?![\s\S])/.test(position)&&Number.isSafeInteger(Number(position))?Number(position):position??'',list:fields['rank_list']??'',period:fields['rank_period']??'',scope:fields['rank_scope']??''};
  return {platform:fields['platform'],externalId:fields['external_id']||null,url:fields['url'],collectedAt:fields['collected_at'],publishedAt:fields['published_at']||null,title:fields['title'],summary:fields['summary'],quote:fields['quote']??'',rank,metrics:csvJson(fields['metrics'],[]),tags:csvJson(fields['tags'],[]),screenshots:csvJson(fields['screenshot_urls'],[])};
}
function metadata(value:TrendCsvMetadata){const parsed=TrendCsvMetadataSchema.safeParse(value);if(!parsed.success)throw new TrendIntakeFileError('INVALID_FILE','CSV metadata');return parsed.data;}

/** Original strict-format import. External column mappings remain an explicit separate operation. */
export function parseTrendCsvFile(input:TrendIntakeFile,meta:TrendCsvMetadata):TrendIntakeEnvelope{
  const rows=csvRows(fileText(input,'CSV file')),headers=rows.shift();
  if(!headers||new Set(headers).size!==headers.length||headers.some(header=>!(TREND_CSV_COLUMNS as readonly string[]).includes(header))||TREND_CSV_REQUIRED_COLUMNS.some(header=>!headers.includes(header)))throw new TrendIntakeFileError('INVALID_FILE','CSV header');
  return envelope({schema:TREND_SIGNAL_PROTOCOL,...metadata(meta),items:rows.map(row=>csvItem(headers,row))},'CSV envelope');
}
function externalTable(input:TrendIntakeFile){
  const rows=csvRows(fileText(input,'CSV file')),headers=rows.shift();
  if(headers&&headers.length>TREND_CSV_SOURCE_COLUMN_LIMIT)throw new TrendIntakeFileError('INPUT_LIMIT','CSV source columns');
  if(!headers||headers.some(header=>!header.trim()||header.length>512||!header.isWellFormed()||header.includes('\0'))||new Set(headers).size!==headers.length)throw new TrendIntakeFileError('INVALID_FILE','CSV source header');
  if(rows.length===0)throw new TrendIntakeFileError('INVALID_FILE','CSV observations');return {headers,rows};
}
export function trendCsvHeaders(input:TrendIntakeFile):readonly string[]{return Object.freeze(externalTable(input).headers);}

/** Validate one explicit mapping against an already-read source header directory. No data rows are invented. */
export function captureTrendCsvMapping(headers:readonly string[],mapping:unknown):TrendCsvMapping&Record<string,string>{
  const parsed=z.record(z.string(),z.string().min(1)).safeParse(mapping);
  if(!parsed.success)throw new TrendIntakeFileError('INVALID_FILE','CSV column mapping');const entries=Object.entries(parsed.data);
  if(entries.some(([target,source])=>!(TREND_CSV_COLUMNS as readonly string[]).includes(target)||!headers.includes(source))||TREND_CSV_REQUIRED_COLUMNS.some(target=>!entries.some(([key])=>key===target))||new Set(entries.map(([,source])=>source)).size!==entries.length)throw new TrendIntakeFileError('INVALID_FILE','CSV column mapping');
  return parsed.data as TrendCsvMapping&Record<string,string>;
}
/** Map only explicitly chosen source columns. Unmapped columns never become extra protocol fields. */
export function parseMappedTrendCsvFile(input:TrendIntakeFile,meta:TrendCsvMetadata,mapping:TrendCsvMapping):TrendIntakeEnvelope{
  const {headers,rows}=externalTable(input),entries=Object.entries(captureTrendCsvMapping(headers,mapping));
  const targets=entries.map(([target])=>target),positions=entries.map(([,source])=>headers.indexOf(source));
  return envelope({schema:TREND_SIGNAL_PROTOCOL,...metadata(meta),items:rows.map(row=>row.length!==headers.length?null:csvItem(targets,positions.map(index=>row[index]!)))},'CSV mapped envelope');
}
