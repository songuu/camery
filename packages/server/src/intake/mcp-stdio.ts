import type {Readable,Writable} from 'node:stream';
import {TREND_INTAKE_BYTES} from '@camery/ir/trend-intake';
import {createTrendIntakeMcpSession,trendIntakeMcpError} from './mcp-session.js';
import type {TrendIntakeHostOptions} from './host.js';

// The original 8 MiB arguments budget remains in the application; this allowance is only for JSON-RPC framing.
export const TREND_INTAKE_MCP_FRAME_BYTES=TREND_INTAKE_BYTES+32768;
async function* frames(input:Readable,signal?:AbortSignal){
  let buffer=Buffer.allocUnsafe(4096),size=0;
  try{
  for await(const value of input){
    if(signal?.aborted)return;
    if(!Buffer.isBuffer(value))throw new Error('Trend intake MCP requires a byte input stream');
    let start=0;
    while(start<value.length){
      if(signal?.aborted)return;
      const newline=value.indexOf(10,start),end=newline===-1?value.length:newline;
      const part=value.subarray(start,end),required=size+part.length;
      if(required>TREND_INTAKE_MCP_FRAME_BYTES)throw new Error('Trend intake MCP input frame too large');
      // Geometric growth also bounds memory when a peer sends millions of one-byte chunks.
      if(required>buffer.length){const next=Buffer.allocUnsafe(Math.min(TREND_INTAKE_MCP_FRAME_BYTES,Math.max(required,buffer.length*2)));buffer.copy(next,0,0,size);buffer=next;}
      part.copy(buffer,size);size=required;
      if(newline===-1)break;
      let frame=buffer.subarray(0,size);size=0;
      if(frame.at(-1)===13)frame=frame.subarray(0,-1);
      // The caller finishes handling this frame before the buffer can be reused.
      yield frame;start=end+1;
    }
  }
  }catch(problem){if(!signal?.aborted)throw problem;}
  if(size&&!signal?.aborted)throw new Error('Trend intake MCP incomplete input frame');
}

/** Sequential reads/writes apply backpressure and leave no in-memory queue of pending database submissions. */
export async function runTrendIntakeStdio(options:TrendIntakeHostOptions&{input:Readable;output:Writable;signal?:AbortSignal}):Promise<void>{
  const {input,output,signal}=options,session=createTrendIntakeMcpSession(options);
  let outputUnavailable=false;
  const stopInput=()=>{input.destroy();},loseOutput=()=>{outputUnavailable=true;stopInput();};
  const write=(message:unknown)=>new Promise<void>((resolve,reject)=>{
    if(outputUnavailable||output.destroyed||output.writableEnded){reject(new Error('Trend intake MCP output unavailable; submission outcome may be unknown'));return;}
    // The original full receipt is retained in both text and structuredContent; no receipt truncation or replacement ACK.
    output.write(JSON.stringify(message)+'\n','utf8',error=>{if(error){loseOutput();reject(new Error('Trend intake MCP output unavailable; submission outcome may be unknown'));}else resolve();});
  });
  signal?.addEventListener('abort',stopInput,{once:true});output.on('error',loseOutput);output.on('close',loseOutput);
  try{
    if(signal?.aborted)return;
    for await(const frame of frames(input,signal)){
      if(signal?.aborted||outputUnavailable)break;
      let value:unknown;
      try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(frame));}
      catch{await write(trendIntakeMcpError(null,-32700,'Parse error'));continue;}
      const response=await session.receive(value);
      // Even after a stop signal an already-started application call returns its real ACK before pools are released.
      if(response)await write(response);
    }
    if(outputUnavailable)throw new Error('Trend intake MCP output unavailable; submission outcome may be unknown');
  }finally{
    session.close();signal?.removeEventListener('abort',stopInput);output.removeListener('error',loseOutput);output.removeListener('close',loseOutput);
  }
}
