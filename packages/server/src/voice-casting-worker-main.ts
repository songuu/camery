import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {VoiceCastingTaskReferenceSchema} from '@camery/ir/voice-casting-launch';
import {VoiceCastingMaterializationCommandSchema,VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES} from '@camery/ir/voice-casting-materialization';
import {captureProjectCommand} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureVoiceCastingWorkerEnvironment,readVoiceCastingWorkerConfig} from './anchors/voice-casting-worker-config.js';
import {CastingWorkerFilePathSchema,readCastingWorkerJson} from './anchors/casting-worker-config.js';
import {createVoiceCastingWorkerRuntime,VoiceCastingUnusedPermitCommandSchema} from './anchors/voice-casting-worker-runtime.js';

type Action='status'|'run'|'monitor'|'archive'|'resume'|'unused'|'materialize';
type Invocation={action:'help'}|{action:Action;file:string};
const usage='Voice casting worker: one exact original task per invocation\n  status|run|monitor|archive|resume <absolute-original-reference.json>\n  unused <absolute-unused-permit-command.json>\n  materialize <absolute-selected-audio-command.json>\n\nUse the exact reference from the original voice launch receipt.\nUnused command: reference, candidateId, expectedFence.\nEnable explicitly with CAMERY_VOICE_CASTING_WORKER_ENABLED=1,\nCAMERY_TENANT_ID, CAMERY_VOICE_CASTING_WORKER_CONFIG_FILE and\nCAMERY_VOICE_CASTING_WORKER_DATABASE_URL_FILE.\nNo automatic migration, queue-wide discovery, replacement launch or budget settlement.\n';
function invocation(input:readonly string[]):Invocation{const args=[...input];if(args.length===0||args.length===1&&['--help','-h'].includes(args[0]!))return {action:'help'};if(args.length===2&&['status','run','monitor','archive','resume','unused','materialize'].includes(args[0]!)&&CastingWorkerFilePathSchema.safeParse(args[1]).success)return {action:args[0] as Action,file:args[1]!};throw new ProjectApplicationError('INVALID_INPUT','voice worker command arguments');}
/** Import is inert; explicit dispatch drains its accepted original before releasing the owned pool. */
export async function runVoiceCastingWorkerCommand(args:readonly string[],environment:Record<string,string|undefined>):Promise<void>{
  const request=invocation(args);if(request.action==='help'){process.stdout.write(usage);return;}const captured=captureVoiceCastingWorkerEnvironment(environment);let stopping=false;
  const requestStop=()=>{stopping=true;process.stderr.write('Voice worker stopping; waiting for the accepted original task.\n');};process.once('SIGINT',requestStop);process.once('SIGTERM',requestStop);
  let runtime:Awaited<ReturnType<typeof createVoiceCastingWorkerRuntime>>|undefined,result:unknown;
  try{
    const config=await readVoiceCastingWorkerConfig(captured);if(!config)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice worker disabled');
    const raw=await readCastingWorkerJson(request.file,request.action==='unused'||request.action==='materialize'?16_384:8192),input=request.action==='materialize'?captureProjectCommand(VoiceCastingMaterializationCommandSchema,raw,'voice selected audio file command',VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES):request.action==='unused'?captureProjectCommand(VoiceCastingUnusedPermitCommandSchema,raw,'voice unused permit command',16_384):captureProjectCommand(VoiceCastingTaskReferenceSchema,raw,'voice exact original command reference',8192);
    if(stopping)throw new ProjectApplicationError('CONFLICT','voice worker stopped before acceptance');runtime=await createVoiceCastingWorkerRuntime(config);if(stopping)throw new ProjectApplicationError('CONFLICT','voice worker stopped before dispatch');
    if(request.action==='status')result=await runtime.observeOriginal(input);else if(request.action==='run')result=await runtime.runOriginal(input);else if(request.action==='monitor')result=await runtime.reconcileKnownMonitor(input);else if(request.action==='archive')result=await runtime.reconcileKnownArchive(input);else if(request.action==='resume')result=await runtime.resumeKnownTail(input);else if(request.action==='materialize')result=await runtime.materialize(input);else result=await runtime.releaseNeverSubmitted(input);
  }finally{try{await runtime?.close();}finally{process.removeListener('SIGINT',requestStop);process.removeListener('SIGTERM',requestStop);}}
  process.stdout.write(JSON.stringify({schema:'camery.voice-casting-worker-result/v1',action:request.action,result},null,2)+'\n');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{await runVoiceCastingWorkerCommand(process.argv.slice(2),process.env);}catch(problem){const code=problem instanceof ProjectApplicationError?problem.code:'EXECUTION_UNCONFIRMED';process.stderr.write(`Voice worker did not confirm a complete result (${code}). Preserve the original reference; do not replace an unknown paid call.\n`);process.exitCode=1;}}
