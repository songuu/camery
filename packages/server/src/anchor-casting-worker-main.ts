import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {AnchorCastingTaskReferenceSchema} from '@camery/ir/anchor-casting-launch';
import {CastingMaterializationCommandSchema,CASTING_MATERIALIZATION_COMMAND_BYTES} from '@camery/ir/anchor-casting-materialization';
import {captureProjectCommand} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureAnchorCastingWorkerEnvironment,readAnchorCastingWorkerConfig,readCastingWorkerJson,CastingWorkerFilePathSchema} from './anchors/casting-worker-config.js';
import {createAnchorCastingWorkerRuntime,CastingUnusedPermitCommandSchema} from './anchors/casting-worker-runtime.js';

type Action='status'|'run'|'monitor'|'archive'|'resume'|'unused'|'materialize';
type Invocation={action:'help'}|{action:Action;file:string};
const usage='Anchor casting worker (one exact original task per invocation)\n  status <absolute-original-reference.json>\n  run <absolute-original-reference.json>\n  monitor <absolute-original-reference.json>\n  archive <absolute-original-reference.json>\n  resume <absolute-original-reference.json>\n  unused <absolute-unused-permit-command.json>\n  materialize <absolute-selected-image-command.json>\n\nReference files contain the exact reference from the original launch receipt.\nUnused commands contain reference, candidateId and expectedFence.\nMaterialize commands contain reference, candidateId, archiveDigest and the proposed assetId.\nMaterialize explicitly writes only the original archived bytes into the configured project asset directory; it does not create or adopt native objects.\nUses CAMERY_TENANT_ID, CAMERY_ANCHOR_CASTING_WORKER_ENABLED=1,\nCAMERY_ANCHOR_CASTING_WORKER_CONFIG_FILE and CAMERY_ANCHOR_CASTING_WORKER_DATABASE_URL_FILE.\nNo automatic migrations, queue-wide discovery, new launch IDs or budget settlement.\n';
function invocation(input:readonly string[]):Invocation{
  const args=[...input];if(args.length===0||args.length===1&&['--help','-h'].includes(args[0]!))return {action:'help'};
  if(args.length===2&&['status','run','monitor','archive','resume','unused','materialize'].includes(args[0]!)&&CastingWorkerFilePathSchema.safeParse(args[1]).success)return {action:args[0] as Action,file:args[1]!};
  throw new ProjectApplicationError('INVALID_INPUT','casting worker command arguments');
}

/** Import is inert. SIGINT/TERM stops accepting work, then awaits the accepted original before closing its pool. */
export async function runAnchorCastingWorkerCommand(args:readonly string[],environment:Record<string,string|undefined>):Promise<void>{
  const request=invocation(args);if(request.action==='help'){process.stdout.write(usage);return;}
  const capturedEnvironment=captureAnchorCastingWorkerEnvironment(environment);let stopping=false;
  const requestStop=()=>{stopping=true;process.stderr.write('Casting worker stopping; waiting for the accepted original task.\n');};
  process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
  let runtime:Awaited<ReturnType<typeof createAnchorCastingWorkerRuntime>>|undefined,result:unknown;
  try{
    const config=await readAnchorCastingWorkerConfig(capturedEnvironment);if(!config)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','casting worker disabled');
    const raw=await readCastingWorkerJson(request.file,request.action==='unused'||request.action==='materialize'?16_384:8192),input=request.action==='materialize'?captureProjectCommand(CastingMaterializationCommandSchema,raw,'casting selected materialization input',CASTING_MATERIALIZATION_COMMAND_BYTES):request.action==='unused'?captureProjectCommand(CastingUnusedPermitCommandSchema,raw,'casting unused permit input',16_384):captureProjectCommand(AnchorCastingTaskReferenceSchema,raw,'casting exact original reference input',8192);
    if(stopping)throw new ProjectApplicationError('CONFLICT','casting worker stopped before acceptance');
    runtime=await createAnchorCastingWorkerRuntime(config);if(stopping)throw new ProjectApplicationError('CONFLICT','casting worker stopped before dispatch');
    if(request.action==='status')result=await runtime.observeOriginal(input);
    else if(request.action==='run')result=await runtime.runOriginal(input);
    else if(request.action==='monitor')result=await runtime.reconcileKnownMonitor(input);
    else if(request.action==='archive')result=await runtime.reconcileKnownArchive(input);
    else if(request.action==='resume')result=await runtime.resumeKnownTail(input);
    else if(request.action==='materialize')result=await runtime.materialize(input);
    else result=await runtime.releaseNeverSubmitted(input);
  }finally{
    try{await runtime?.close();}finally{process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);}
  }
  process.stdout.write(JSON.stringify({schema:'camery.anchor-casting-worker-result/v1',action:request.action,result},null,2)+'\n');
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await runAnchorCastingWorkerCommand(process.argv.slice(2),process.env);}
  catch(error){const code=error instanceof ProjectApplicationError?error.code:'EXECUTION_UNCONFIRMED';process.stderr.write(`Casting worker did not confirm a complete command result (${code}). Preserve the original reference; do not create a replacement launch for an unknown paid call.\n`);process.exitCode=1;}
}
