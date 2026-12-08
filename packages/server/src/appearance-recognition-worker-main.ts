import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {AppearanceRecognitionTaskReferenceSchema} from '@camery/ir/appearance-recognition-run';
import {captureProjectCommand} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureAppearanceRecognitionWorkerEnvironment,readAppearanceRecognitionWorkerConfig,readRecognitionWorkerJson,RecognitionWorkerFilePathSchema} from './anchors/appearance-recognition-worker-config.js';
import {createAppearanceRecognitionWorkerRuntime} from './anchors/appearance-recognition-worker-runtime.js';

type Invocation={action:'help'}|{action:'status'|'run'|'resume';file:string};
const usage='Appearance recognition worker (one installed original task per invocation)\n  status <absolute-original-reference.json>\n  run <absolute-original-reference.json>\n  resume <absolute-original-reference.json>\n\nReference files contain the exact reference from an actual original launch receipt.\nThe trusted worker manifest must contain that same full reference in originals.\nUses CAMERY_TENANT_ID, CAMERY_APPEARANCE_RECOGNITION_WORKER_ENABLED=1,\nCAMERY_APPEARANCE_RECOGNITION_WORKER_CONFIG_FILE and CAMERY_APPEARANCE_RECOGNITION_WORKER_DATABASE_URL_FILE.\nModel entries name explicit profileFile/tokenFile pairs; installed executions must match the saved original profile exactly.\nResume explicitly requeues only a failed original with a complete recorded paid decision; use run separately to replay its cached prefix and persist/finish tail.\nNo automatic migrations, queue discovery, replacement task, unknown-call retry, native adoption or budget settlement.\n';
function invocation(input:readonly string[]):Invocation{
  const args=[...input];if(args.length===0||args.length===1&&['--help','-h'].includes(args[0]!))return {action:'help'};
  if(args.length===2&&(args[0]==='status'||args[0]==='run'||args[0]==='resume')&&RecognitionWorkerFilePathSchema.safeParse(args[1]).success)return {action:args[0],file:args[1]!};
  throw new ProjectApplicationError('INVALID_INPUT','recognition worker command arguments');
}
/** Import is inert. A stop signal prevents dispatch and drains an accepted exact task before pool shutdown. */
export async function runAppearanceRecognitionWorkerCommand(args:readonly string[],environment:Record<string,string|undefined>):Promise<void>{
  const request=invocation(args);if(request.action==='help'){process.stdout.write(usage);return;}
  const capturedEnvironment=captureAppearanceRecognitionWorkerEnvironment(environment);let stopping=false;
  const requestStop=()=>{stopping=true;process.stderr.write('Appearance recognition worker stopping; waiting for the accepted original task.\n');};
  process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
  let runtime:Awaited<ReturnType<typeof createAppearanceRecognitionWorkerRuntime>>|undefined,result:unknown;
  try{
    const config=await readAppearanceRecognitionWorkerConfig(capturedEnvironment);if(!config)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','recognition worker disabled');
    const reference=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,await readRecognitionWorkerJson(request.file,8192),'recognition command original reference',8192);
    if(stopping)throw new ProjectApplicationError('CONFLICT','recognition worker stopped before acceptance');
    runtime=await createAppearanceRecognitionWorkerRuntime(config);if(stopping)throw new ProjectApplicationError('CONFLICT','recognition worker stopped before dispatch');
    result=request.action==='status'?await runtime.observeOriginal(reference):request.action==='resume'?await runtime.resumeKnownTail(reference):await runtime.runOriginal(reference);
  }finally{
    try{await runtime?.close();}finally{process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);}
  }
  process.stdout.write(JSON.stringify({schema:'camery.appearance-recognition-worker-result/v1',action:request.action,result},null,2)+'\n');
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await runAppearanceRecognitionWorkerCommand(process.argv.slice(2),process.env);}
  catch(problem){const code=problem instanceof ProjectApplicationError?problem.code:'EXECUTION_UNCONFIRMED';process.stderr.write(`Appearance recognition worker did not confirm a complete command result (${code}). Preserve the original reference and journal; do not replace an unknown paid call.\n`);process.exitCode=1;}
}
