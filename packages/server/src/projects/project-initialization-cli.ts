import {Pool} from 'pg';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PROJECT_INITIALIZATION_PLAN_FILE_BYTES} from '@camery/ir/project-initialization-plan';
import {ProjectApplicationError} from './intent-contracts.js';
import {ProjectInitializationInstaller} from './project-initialization-store.js';
import {migrateProjectInitializations} from './project-initialization-migrate.js';
import {newProjectObjectId} from './ids.js';
import {captureInitializationInstallerEnvironment,readInitializationInstallerConfig,InitializationFilePathSchema} from './project-initialization-installer-config.js';
import {readInitializationFile,exportInitializationFile} from './project-initialization-files.js';
import {PROJECT_INITIALIZATION_FILE_BYTES,captureInitializationPlan,captureInitializationRequest,prepareInitializationRequest,type ProjectInitializationPlan,type ProjectInitializationRequest} from './project-initialization-request.js';

type Invocation={action:'help'}|{action:'migrate'}|{action:'prepare';input:string;output:string}|{action:'initialize'|'record';input:string};
const usage='Project initialization installer\n  prepare <plan.json> --out <new-frozen-request.json>\n  initialize <frozen-request.json>\n  record <frozen-request.json>\n  migrate\n\nUses CAMERY_TENANT_ID and CAMERY_PROJECT_INITIALIZATION_DATABASE_URL_FILE.\nNew initialization and explicit migrate require CAMERY_PROJECT_INITIALIZATION_ENABLED=1.\nPrepare and original record recovery do not require new writes to be enabled.\n';
function invocation(input:readonly string[]):Invocation{
  const args=[...input];if(args.length===0||args.length===1&&['--help','-h'].includes(args[0]!))return {action:'help'};
  if(args.length===1&&args[0]==='migrate')return {action:'migrate'};
  if(args.length===4&&args[0]==='prepare'&&args[2]==='--out'&&InitializationFilePathSchema.safeParse(args[1]).success&&InitializationFilePathSchema.safeParse(args[3]).success)return {action:'prepare',input:args[1]!,output:args[3]!};
  if(args.length===2&&(args[0]==='initialize'||args[0]==='record')&&InitializationFilePathSchema.safeParse(args[1]).success)return {action:args[0],input:args[1]!};
  throw new ProjectApplicationError('INVALID_INPUT','project initialization command arguments');
}
/** This entry never runs on import and never uses ordinary server credentials or automatically migrates. */
export async function runProjectInitializationInstaller(args:readonly string[],environment:Record<string,string|undefined>):Promise<void>{
  const task=invocation(args);if(task.action==='help'){process.stdout.write(usage);return;}
  const capturedEnvironment=captureInitializationInstallerEnvironment(environment);
  let plan:ProjectInitializationPlan|undefined,request:ProjectInitializationRequest|undefined;
  if(task.action==='prepare')plan=captureInitializationPlan(await readInitializationFile(task.input,PROJECT_INITIALIZATION_PLAN_FILE_BYTES));
  else if(task.action!=='migrate')request=captureInitializationRequest(await readInitializationFile(task.input,PROJECT_INITIALIZATION_FILE_BYTES));
  const config=await readInitializationInstallerConfig(capturedEnvironment),scope=plan?.scope??request?.scope;
  if(scope&&scope.tenantId!==config.tenantId)throw new ProjectApplicationError('CONFLICT','project initialization configured tenant');
  if(task.action==='migrate'&&!config.newWritesEnabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','project initialization migration disabled');
  const pool=new Pool({connectionString:config.databaseUrl,max:1,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:15000,statement_timeout:15000});
  pool.on('error',()=>{process.stderr.write('Project initialization installer database connection unavailable.\n');});
  let result:unknown;
  try{
    const installer=new ProjectInitializationInstaller(pool,newProjectObjectId);
    if(task.action==='migrate'){await migrateProjectInitializations(pool);result={schema:'camery.project-initialization-result/v1',action:'migrate',migrations:'recorded',initializedProject:false};}
    else if(task.action==='prepare'){const binding=await installer.prepare(plan!.scope);result=prepareInitializationRequest(plan!,binding);}
    else{
      let data;
      if(task.action==='record')data=await installer.record(request!.scope,request!.command);
      else{
        // Recover a committed original before applying the new-write flag; a missing record never proves a prior attempt did not commit.
        try{data=await installer.record(request!.scope,request!.command);}catch(error){if(!(error instanceof ProjectApplicationError)||error.code!=='NOT_FOUND'||error.operation!=='project initialization original record')throw error;if(!config.newWritesEnabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','project initialization new writes disabled');data=await installer.initialize(request!.scope,request!.command);}
      }
      result={schema:'camery.project-initialization-result/v1',action:task.action,record:data,currentness:'not_checked',dispatch:'not_requested'};
    }
  // oxlint-disable-next-line eslint/no-unsafe-finally -- Pool shutdown failures must remain redacted as STORAGE_FAILED.
  }finally{try{await pool.end();}catch{throw new ProjectApplicationError('STORAGE_FAILED','project initialization installer connection shutdown');}}
  if(task.action==='prepare'){
    const frozen=captureInitializationRequest(result);await exportInitializationFile(task.output,frozen);
    process.stdout.write(JSON.stringify({schema:'camery.project-initialization-export/v1',action:'prepare',exported:true,initializationId:frozen.command.initializationId,commandDigest:frozen.commandDigest,requestDigest:frozen.requestDigest,initializedProject:false})+'\n');
  }else process.stdout.write(JSON.stringify(result,null,2)+'\n');
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await runProjectInitializationInstaller(process.argv.slice(2),process.env);}catch(error){const code=error instanceof ProjectApplicationError?error.code:'STORAGE_FAILED',recovery=process.argv[2]==='initialize'?' Preserve the original request file; use record to recover an uncertain initialization.':process.argv[2]==='prepare'?' The complete frozen export was not confirmed; existing output files are never overwritten.':'';process.stderr.write(`Project initialization installer did not confirm a complete result (${code}).${recovery}\n`);process.exitCode=1;}
}
