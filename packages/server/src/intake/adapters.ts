import {TREND_INTAKE_BATCH_LIMIT,TREND_SIGNAL_PROTOCOL,type TrendIntakeReceipt} from '@camery/ir/trend-intake';
import {parseTrendJsonFile as parseJson,parseTrendCsvFile as parseCsv,TrendIntakeFileError} from '@camery/ir/trend-intake-files';
import type {TrendIntakeFile,TrendCsvMetadata} from '@camery/ir/trend-intake-files';
import type {TrendIntakeApplication} from './application.js';
import {IntakeError,type CollectorContext} from './contracts.js';
import {intakeSnapshot} from './data.js';

export {TREND_CSV_COLUMNS} from '@camery/ir/trend-intake-files';
export type {TrendIntakeFile,TrendCsvMetadata} from '@camery/ir/trend-intake-files';
export type CollectorContextResolver=(invocation:unknown)=>CollectorContext|Promise<CollectorContext>;
export const TREND_INTAKE_HTTP_ROUTE={method:'POST',path:'/api/v1/intake/signals'} as const;
/** Hosts mount the transport and resolve credentials; this declaration does not expose a public route. */
export const TREND_INTAKE_MCP_TOOL={
  name:'camery.submit_trend_signals',
  description:'Submit an observation batch using a collector context supplied by the trusted host.',
  inputSchema:{type:'object',additionalProperties:false,required:['schema','collectorId','idempotencyKey','items'],properties:{
    schema:{type:'string',const:TREND_SIGNAL_PROTOCOL},
    collectorId:{type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'},
    idempotencyKey:{type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'},
    dryRun:{type:'boolean',default:false},
    items:{type:'array',minItems:1,maxItems:TREND_INTAKE_BATCH_LIMIT,items:{}},
  }},
} as const;

function fileResult<T>(read:()=>T):T{
  try{return read();}catch(error){if(error instanceof TrendIntakeFileError)throw new IntakeError(error.code,error.operation);throw new IntakeError('INVALID_FILE','file parser');}
}
/** Browser preparation and server submission share the exact file grammar, while the host keeps its data boundary. */
export function parseTrendJsonFile(input:TrendIntakeFile){return fileResult(()=>parseJson(input));}
export function parseTrendCsvFile(input:TrendIntakeFile,metadata:TrendCsvMetadata){
  let captured:unknown;try{captured=intakeSnapshot(metadata);}catch{throw new IntakeError('INVALID_FILE','CSV metadata');}
  return fileResult(()=>parseCsv(input,captured as TrendCsvMetadata));
}

export function createTrendIntakeAdapters(app:Pick<TrendIntakeApplication,'submit'>,resolve:CollectorContextResolver){
  const submit=async(command:()=>unknown,invocation:unknown):Promise<TrendIntakeReceipt>=>{
    let context:CollectorContext;
    try{context=await resolve(invocation);}catch{throw new IntakeError('INVALID_INPUT','collector context resolution');}
    const payload=command();
    try{return await app.submit(context,payload);}catch(error){if(error instanceof IntakeError)throw error;throw new IntakeError('STORAGE_FAILED','submission');}
  };
  return {
    http:({body}:{body:unknown},invocation:unknown)=>submit(()=>body,invocation),
    mcp:(args:unknown,invocation:unknown)=>submit(()=>args,invocation),
    json:(input:TrendIntakeFile,invocation:unknown)=>submit(()=>parseTrendJsonFile(input),invocation),
    csv:(input:TrendIntakeFile,metadata:TrendCsvMetadata,invocation:unknown)=>submit(()=>parseTrendCsvFile(input,metadata),invocation),
  };
}
