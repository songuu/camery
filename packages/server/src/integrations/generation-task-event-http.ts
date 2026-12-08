import {Readable} from 'node:stream';
import type {FastifyReply} from 'fastify';
import {AccessError} from '@camery/access';
import {GenerationTaskEventFrameSchema,GENERATION_TASK_EVENT_FRAME_BYTES,GENERATION_TASK_EVENT_MAX_FRAMES,GENERATION_TASK_EVENT_STREAM_BYTES,GENERATION_TASK_EVENT_READS,GENERATION_TASK_EVENT_POLL_MS,type GenerationTaskEventQuery,type GenerationTaskEventCursor} from '@camery/ir/generation-task-events';
import {generationCapture,generationDigest,GenerationError} from './generation-data.js';
import type {PostgresGenerationTasks} from './generation-tasks.js';

type Batch=Awaited<ReturnType<PostgresGenerationTasks['observe']>>;
/** Cancellation stops the read stream, never the original task. In-flight SQL may finish and releases its own read-only client. */
function abortable<T>(read:()=>Promise<T>,signal:AbortSignal):Promise<T>{return new Promise((resolve,reject)=>{const stop=()=>reject(new Error('task event stream closed'));if(signal.aborted){stop();return;}signal.addEventListener('abort',stop,{once:true});Promise.resolve().then(read).then(value=>{signal.removeEventListener('abort',stop);resolve(value);},problem=>{signal.removeEventListener('abort',stop);reject(problem);});});}
function pause(signal:AbortSignal){return new Promise<void>((resolve,reject)=>{const stop=()=>{clearTimeout(timer);reject(new Error('task event stream closed'));},timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},GENERATION_TASK_EVENT_POLL_MS);if(signal.aborted){stop();return;}signal.addEventListener('abort',stop,{once:true});});}

/** Bounded SSE window over authorized same-database observations, without an event log or provider connection of its own. */
export async function sendGenerationTaskEventStream(reply:FastifyReply,query:GenerationTaskEventQuery,read:(cursor:GenerationTaskEventCursor|undefined)=>Promise<Batch>){
  const disconnected=new AbortController(),signal=AbortSignal.any([disconnected.signal,AbortSignal.timeout(24000)]),close=()=>disconnected.abort();reply.raw.on('close',close);if(reply.raw.destroyed)close();const cleanup=()=>reply.raw.off('close',close);
  let first:Batch;try{first=await abortable(()=>read(query.cursor),signal);}catch(problem){cleanup();throw problem;}
  const {scope,generationId,operationId,requestDigest}=first.cursor;let sequence=0,totalBytes=0;
  function encode(payload:Record<string,unknown>){const body={contractVersion:1,scope,generationId,operationId,requestDigest,sessionId:query.sessionId,sequence:++sequence,...payload},frame=generationCapture(GenerationTaskEventFrameSchema,{...body,digest:generationDigest(body,GENERATION_TASK_EVENT_FRAME_BYTES)},GENERATION_TASK_EVENT_FRAME_BYTES),wire=('cursor' in frame?'id: '+frame.cursor.digest+'\n':'')+'event: '+frame.kind+'\ndata: '+JSON.stringify(frame)+'\n\n',bytes=Buffer.from(wire);totalBytes+=bytes.byteLength;if(sequence>GENERATION_TASK_EVENT_MAX_FRAMES||totalBytes>GENERATION_TASK_EVENT_STREAM_BYTES)throw new GenerationError('INPUT_LIMIT','complete task event stream window');return bytes;}
  async function* frames(){let previous=first.cursor;try{
    yield encode({kind:'snapshot',reason:first.reason,snapshot:first.snapshot,cursor:first.cursor,events:first.events});
    for(let index=1;index<GENERATION_TASK_EVENT_READS;index++){
      await pause(signal);const batch=await abortable(()=>read(previous),signal);if(signal.aborted)return;
      if(batch.reason!=='connected')yield encode({kind:'snapshot',reason:batch.reason,snapshot:batch.snapshot,cursor:batch.cursor,events:batch.events});
      else if(batch.cursor.stateDigest!==previous.stateDigest||batch.cursor.durableEventId!==previous.durableEventId||batch.cursor.progressRevision!==previous.progressRevision)yield encode({kind:'change',snapshot:batch.snapshot,cursor:batch.cursor,events:batch.events});
      else yield encode({kind:'heartbeat',cursor:batch.cursor});previous=batch.cursor;
    }
    if(!signal.aborted)yield encode({kind:'end',reason:'window_complete',cursor:previous});
  }catch(problem){if(!signal.aborted){const denied=problem instanceof AccessError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code)||typeof problem==='object'&&problem!==null&&'code' in problem&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING','PROJECT_BINDING_MISSING'].includes(String(problem.code));yield encode(denied?{kind:'access_revoked'}:{kind:'unavailable',reason:'read_failed'});}}
  finally{cleanup();}}
  const stream=Readable.from(frames(),{objectMode:false});stream.once('close',()=>{disconnected.abort();cleanup();});
  try{return reply.status(200).header('Content-Type','text/event-stream; charset=utf-8').header('Cache-Control','no-store').header('X-Accel-Buffering','no').header('X-Content-Type-Options','nosniff').send(stream);}catch(problem){stream.destroy();cleanup();throw problem;}
}
