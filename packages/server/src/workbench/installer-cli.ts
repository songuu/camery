import {Pool} from 'pg';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {WorkbenchDraftError} from './draft-data.js';
import {readWorkbenchInstallerConfig} from './installer-config.js';
import {migrateWorkbenchDrafts} from './migrate.js';
import migrationFiles from './migration-files.json' with {type:'json'};

const usage='Workbench schema installer\n  migrate\n\nUses only CAMERY_WORKBENCH_INSTALLER_DATABASE_URL_FILE.\nExplicit migrate installs the shared author draft/layout schema; it does not grant runtime roles, initialize native projects or start generation.\nNo arguments or --help prints this help without reading configuration or connecting to a database.\n';
function invocation(args:readonly string[]):'help'|'migrate'{
  if(args.length===0||args.length===1&&(args[0]==='--help'||args[0]==='-h'))return 'help';
  if(args.length===1&&args[0]==='migrate')return 'migrate';
  throw new WorkbenchDraftError('INVALID_INPUT','workbench installer arguments');
}

/** Importing this entry never installs anything. Only the explicit migrate action can open an installer connection. */
export async function runWorkbenchInstaller(args:readonly string[],environment:Record<string,string|undefined>):Promise<void>{
  if(invocation(args)==='help'){process.stdout.write(usage);return;}
  const config=await readWorkbenchInstallerConfig(environment),pool=new Pool({connectionString:config.databaseUrl,max:1,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:35000,statement_timeout:30000});
  pool.on('error',()=>{process.stderr.write('Workbench installer database connection unavailable.\n');});
  // oxlint-disable-next-line eslint/no-unsafe-finally -- Pool shutdown failures must remain redacted as STORAGE_FAILED.
  try{await migrateWorkbenchDrafts(pool);}finally{try{await pool.end();}catch{throw new WorkbenchDraftError('STORAGE_FAILED','workbench installer connection shutdown');}}
  process.stdout.write(JSON.stringify({schema:'camery.workbench-installation-result/v1',action:'migrate',migrations:'recorded',migrationVersions:migrationFiles.map((_name,index)=>index+1),runtimePermissions:'not_changed',formalContent:'not_changed',dispatch:'not_requested'})+'\n');
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await runWorkbenchInstaller(process.argv.slice(2),process.env);}catch(problem){const code=problem instanceof WorkbenchDraftError?problem.code:'STORAGE_FAILED';process.stderr.write(`Workbench installer did not confirm a complete result (${code}). Retain the migration ledger; rerun the same release to recover through its checksums.\n`);process.exitCode=1;}
}
