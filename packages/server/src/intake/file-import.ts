import {open} from 'node:fs/promises';
import {z} from 'zod';
import {TREND_INTAKE_BYTES,type TrendIntakeReceipt} from '@camery/ir/trend-intake';
import {TrendCsvMetadataSchema} from '@camery/ir/trend-intake-files';
import {parseTrendCsvFile,parseTrendJsonFile} from './adapters.js';
import {createTrendIntakeHost,type TrendIntakeHostOptions} from './host.js';
import {IntakeError} from './contracts.js';
import {IntakeFilePathSchema,readTrendIntakeFileBytes} from './local-files.js';

const common={inputFile:IntakeFilePathSchema,receiptFile:IntakeFilePathSchema,commit:z.boolean()};
const Command=z.discriminatedUnion('format',[
  z.strictObject({...common,format:z.literal('json')}),
  z.strictObject({...common,format:z.literal('csv'),metadataFile:IntakeFilePathSchema}),
]);
export type TrendIntakeFileCommand=z.infer<typeof Command>;
export function parseTrendIntakeFileArguments(args:readonly string[]):TrendIntakeFileCommand{
  if(args.length>9)throw new IntakeError('INVALID_INPUT','file command arguments');
  const flags=new Map<string,string|true>();
  for(let index=0;index<args.length;index++){
    const name=args[index]!;
    if(!['--format','--file','--receipt','--metadata','--commit'].includes(name)||flags.has(name))throw new IntakeError('INVALID_INPUT','file command arguments');
    if(name==='--commit'){flags.set(name,true);continue;}
    const value=args[++index];if(value===undefined||value.startsWith('--'))throw new IntakeError('INVALID_INPUT','file command argument value');flags.set(name,value);
  }
  const parsed=Command.safeParse({format:flags.get('--format'),inputFile:flags.get('--file'),receiptFile:flags.get('--receipt'),commit:flags.has('--commit'),...(flags.has('--metadata')?{metadataFile:flags.get('--metadata')}:{})});
  if(!parsed.success)throw new IntakeError('INVALID_INPUT','file command arguments');
  return Object.freeze(parsed.data);
}

/** Read one frozen file snapshot, invoke the original file adapter once, and preserve its full receipt. */
export async function importTrendIntakeFile(options:TrendIntakeHostOptions&{command:TrendIntakeFileCommand;signal?:AbortSignal}):Promise<TrendIntakeReceipt>{
  const parsed=Command.safeParse(options.command);if(!parsed.success)throw new IntakeError('INVALID_INPUT','file import command');
  const command=parsed.data,signal=options.signal;
  signal?.throwIfAborted();
  const input=await readTrendIntakeFileBytes(command.inputFile,TREND_INTAKE_BYTES,'observation input file');
  let metadata:z.infer<typeof TrendCsvMetadataSchema>|undefined;
  if(command.format==='csv'){
    try{
      const bytes=await readTrendIntakeFileBytes(command.metadataFile,32768,'CSV metadata file');
      metadata=Object.freeze(TrendCsvMetadataSchema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))));
    }catch(problem){if(problem instanceof IntakeError)throw problem;throw new IntakeError('INVALID_FILE','CSV metadata file');}
  }
  // Apply the explicit write switch before reserving output. The host later parses these same bytes with the same grammar.
  const envelope=command.format==='json'?parseTrendJsonFile(input):parseTrendCsvFile(input,metadata!);
  if(!envelope.dryRun&&!command.commit)throw new IntakeError('INVALID_INPUT','formal file requires commit switch');
  if(envelope.dryRun&&command.commit)throw new IntakeError('INVALID_INPUT','commit switch with dryRun file');
  const submit=options.application.submit.bind(options.application);
  const host=createTrendIntakeHost({tenantId:options.tenantId,resolveContext:options.resolveContext.bind(options),application:{submit:(context,payload)=>{
    // Stop can prevent a call still resolving host context; once submitted, await the real transaction and ACK.
    signal?.throwIfAborted();return submit(context,payload);
  }}});
  signal?.throwIfAborted();
  let handle:Awaited<ReturnType<typeof open>>;
  try{handle=await open(command.receiptFile,'wx',0o600);}catch{throw new IntakeError('STORAGE_FAILED','reserve new receipt file');}
  let receipt:TrendIntakeReceipt,closeFailed=false;
  try{
    signal?.throwIfAborted();
    const invocation=Object.freeze({transport:'file' as const,format:command.format});
    receipt=command.format==='json'?await host.json(input,invocation):await host.csv(input,metadata!,invocation);
    const bytes=Buffer.from(JSON.stringify(receipt),'utf8');if(bytes.length>TREND_INTAKE_BYTES)throw new IntakeError('INPUT_LIMIT','complete receipt file');
    await handle.writeFile(bytes);await handle.sync();
  }catch(problem){if(problem instanceof IntakeError)throw problem;throw new IntakeError('STORAGE_FAILED','file submission or receipt output');}
  finally{try{await handle.close();}catch{closeFailed=true;}}
  if(closeFailed)throw new IntakeError('STORAGE_FAILED','receipt file close');
  return receipt;
}
