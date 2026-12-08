import {GenerationTaskEventFrameSchema,GenerationTaskEventCursorSchema,generationTaskEventState,GENERATION_TASK_EVENT_FRAME_BYTES,GENERATION_TASK_EVENT_STREAM_BYTES,GENERATION_TASK_EVENT_MAX_FRAMES,type GenerationTaskEventFrame,type GenerationTaskEventQuery} from '@camery/ir/generation-task-events';
import type {GenerationJob} from '@camery/ir/integration-generation';
import {snapshotJson} from '@camery/methods/json';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError} from '../../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {checkGenerationTaskSnapshot} from '../generation/generation-task-data.js';

export async function checkGenerationTaskEventFrame(input:unknown,scope:GenerationJob['scope'],query:GenerationTaskEventQuery){
  try{const frame=GenerationTaskEventFrameSchema.parse(snapshotJson(input,GENERATION_TASK_EVENT_FRAME_BYTES,131072)),{digest,...body}=frame;if(!jsonEqual(frame.scope,scope)||frame.generationId!==query.generationId||frame.sessionId!==query.sessionId||digest!==await screenplayPreparationHash(body))throw new Error();
    if('cursor' in frame){const {digest:sha,...cursor}=frame.cursor;GenerationTaskEventCursorSchema.parse(frame.cursor);if(!jsonEqual(cursor.scope,scope)||cursor.generationId!==frame.generationId||cursor.operationId!==frame.operationId||cursor.requestDigest!==frame.requestDigest||sha!==await screenplayPreparationHash(cursor))throw new Error();}
    if('snapshot' in frame){const snapshot=await checkGenerationTaskSnapshot(frame.snapshot);if(!jsonEqual(snapshot.scope,scope)||snapshot.job.generationId!==frame.generationId||snapshot.job.operationId!==frame.operationId||snapshot.job.requestDigest!==frame.requestDigest||frame.cursor.progressRevision!==(snapshot.progress?.revision??'0')||frame.cursor.stateDigest!==await screenplayPreparationHash(generationTaskEventState(snapshot)))throw new Error();let prior=0n;for(const event of frame.events){const id=BigInt(event.id);if(id<=prior||id>BigInt(frame.cursor.durableEventId))throw new Error();prior=id;}}
    freezeScreenplayPreparation(frame);return frame;
  }catch{throw new ApiError('BAD_RESPONSE');}
}

/** A bounded LF-framed SSE decoder. One fixed byte buffer keeps arbitrarily fragmented UTF-8 linear and complete. */
export async function readGenerationTaskEventResponse(response:Response,scope:GenerationJob['scope'],query:GenerationTaskEventQuery,onFrame:(frame:GenerationTaskEventFrame)=>Promise<void>|void,signal?:AbortSignal){
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;try{
    if(response.status!==200||response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='text/event-stream'||!response.body)throw new ApiError('BAD_RESPONSE');reader=response.body.getReader();const buffer=new Uint8Array(GENERATION_TASK_EVENT_FRAME_BYTES+256),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,total=0,count=0,priorLF=false;
    for(;;){if(signal?.aborted)throw new ApiError('CANCELLED');const next=await reader.read();if(next.done)throw new ApiError('NETWORK_FAILED');if(!(next.value instanceof Uint8Array))throw new ApiError('BAD_RESPONSE');total+=next.value.byteLength;if(total>GENERATION_TASK_EVENT_STREAM_BYTES)throw new ApiError('INPUT_LIMIT');
      for(const byte of next.value){if(size>=buffer.byteLength)throw new ApiError('INPUT_LIMIT');buffer[size++]=byte;const complete=priorLF&&byte===10;priorLF=byte===10;if(!complete)continue;if(++count>GENERATION_TASK_EVENT_MAX_FRAMES)throw new ApiError('INPUT_LIMIT');
        let text:string;try{text=decoder.decode(buffer.subarray(0,size));}catch{throw new ApiError('BAD_RESPONSE');}size=0;priorLF=false;const lines=text.slice(0,-2).split('\n');let id:string|null=null;if(lines[0]?.startsWith('id: '))id=lines.shift()!.slice(4);if(lines.length!==2||!lines[0]?.startsWith('event: ')||!lines[1]?.startsWith('data: '))throw new ApiError('BAD_RESPONSE');let value:unknown;try{value=JSON.parse(lines[1].slice(6));}catch{throw new ApiError('BAD_RESPONSE');}const frame=await checkGenerationTaskEventFrame(value,scope,query);if(lines[0].slice(7)!==frame.kind||('cursor' in frame?id!==frame.cursor.digest:id!==null))throw new ApiError('BAD_RESPONSE');if(signal?.aborted)throw new ApiError('CANCELLED');await onFrame(frame);if(frame.kind==='end'||frame.kind==='unavailable'||frame.kind==='access_revoked')return;
      }
    }
  }catch(problem){if(signal?.aborted)throw new ApiError('CANCELLED');if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof Error&&problem.name==='TimeoutError'?'TIMEOUT':'NETWORK_FAILED');}
  finally{try{if(reader){try{await reader.cancel();}finally{reader.releaseLock();}}else await response.body?.cancel();}catch{/* The original read stream may already be closed or aborted. */}}
}
