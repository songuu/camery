import {Pool} from 'pg';
import {TrendIntakeApplication} from './intake/application.js';
import {PostgresIntakeRepository} from './intake/repository.js';
import {IntakeError} from './intake/contracts.js';
import {readTrendIntakeLocalConfig} from './intake/local-config.js';
import {parseTrendIntakeFileArguments,importTrendIntakeFile} from './intake/file-import.js';
import {releaseResources} from './shutdown.js';

const stop=new AbortController(),requestStop=()=>stop.abort();
process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
// The write callback reports summary delivery failure; retain a listener until cleanup to consume the stream error event.
const consumeOutputError=()=>{};process.stdout.on('error',consumeOutputError);
let pool:Pool|undefined;
try{
  const command=parseTrendIntakeFileArguments(process.argv.slice(2));stop.signal.throwIfAborted();
  const config=await readTrendIntakeLocalConfig(process.env,'FILE');if(!config)throw new IntakeError('INVALID_INPUT','file host disabled');
  stop.signal.throwIfAborted();
  pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:1,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
  pool.on('error',()=>console.error('Trend intake file database connection unavailable'));
  const application=new TrendIntakeApplication(new PostgresIntakeRepository(pool));
  const receipt=await importTrendIntakeFile({tenantId:config.tenantId,application,resolveContext:()=>config.collector,command,signal:stop.signal});
  await new Promise<void>((resolve,reject)=>{
    process.stdout.write(JSON.stringify({receiptWritten:true,dryRun:receipt.dryRun,replayed:receipt.replayed,counts:receipt.counts})+'\n',error=>{if(error)reject(new IntakeError('STORAGE_FAILED','completion summary output'));else resolve();});
  });
  process.exitCode=receipt.counts.rejected>0?2:0;
}catch(problem){
  const code=problem instanceof IntakeError?problem.code:'STORAGE_FAILED',operation=problem instanceof IntakeError?problem.operation:'deployment or storage';
  console.error(`Trend intake file did not confirm a complete result (${code}; ${operation}). Preserve the original input, metadata and batch key; an unacknowledged formal submission may have committed. Existing output paths are never overwritten or deleted.`);
  console.error('Usage: --format json|csv --file <input> --receipt <new-output.json> [--metadata <csv-metadata.json>] [--commit]. Formal input requires --commit; dryRun input rejects --commit.');
  process.exitCode=1;
}finally{
  // Never release storage while the original submission or receipt file is still being handled.
  if(!await releaseResources([()=>pool?.end()])){console.error('Trend intake file storage shutdown failed; preserve the original receipt and batch key');process.exitCode=1;}
  process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);
  process.stdout.removeListener('error',consumeOutputError);
}
