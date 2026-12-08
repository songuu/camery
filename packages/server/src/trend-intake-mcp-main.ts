import {Pool} from 'pg';
import {TrendIntakeApplication} from './intake/application.js';
import {PostgresIntakeRepository} from './intake/repository.js';
import {readTrendIntakeMcpConfig} from './intake/mcp-config.js';
import {runTrendIntakeStdio} from './intake/mcp-stdio.js';
import {releaseResources} from './shutdown.js';

const stop=new AbortController(),requestStop=()=>stop.abort();
process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
let pool:Pool|undefined;
try{
  const config=await readTrendIntakeMcpConfig(process.env);
  if(config){
    pool=new Pool({connectionString:config.databaseUrl,options:'-c search_path=pg_catalog',max:2,connectionTimeoutMillis:5000,query_timeout:30000,statement_timeout:30000});
    pool.on('error',()=>console.error('Trend intake MCP database connection unavailable'));
    const application=new TrendIntakeApplication(new PostgresIntakeRepository(pool));
    await runTrendIntakeStdio({tenantId:config.tenantId,application,resolveContext:()=>config.collector,input:process.stdin,output:process.stdout,signal:stop.signal});
  }else console.error('Trend intake MCP disabled; explicit deployment configuration required');
}catch{
  // stdout is exclusively JSON-RPC. Neither database URLs nor submitted observations belong in diagnostics.
  console.error('Trend intake MCP unavailable; check deployment and installed intake storage. An unacknowledged submission may have committed; retain its original batch key.');
  process.exitCode=1;
}finally{
  // Shutdown waits for the original application call and output callback before releasing storage.
  if(!await releaseResources([()=>pool?.end()])){console.error('Trend intake MCP storage shutdown failed');process.exitCode=1;}
  process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);
}
