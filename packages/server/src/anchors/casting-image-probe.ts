import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {z} from 'zod';
import {parseStrictJson} from '@camery/ir/node';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CastingImageProbeSchema,type CastingImageProbe} from './casting-execution.js';

export const CastingImageProbeConfigSchema=z.strictObject({executablePath:z.string().min(1).max(4096).refine(value=>isAbsolute(value)&&!/[\r\n\0]/.test(value)),timeoutMs:z.int().min(1000).max(60_000),maximumPixels:z.int().min(1).max(67_108_864)});
export type CastingImageProbeConfig=z.infer<typeof CastingImageProbeConfigSchema>;
// ffprobe versions may include nested tags/dispositions; select only the bounded decoded-frame evidence we consume.
const Output=z.object({streams:z.array(z.object({codec_name:z.enum(['png','mjpeg','webp']),codec_type:z.literal('video'),width:CastingImageProbeSchema.shape.width,height:CastingImageProbeSchema.shape.height,nb_read_frames:z.literal('1')})).length(1)});
const MEDIA_BYTES=67_108_864,OUTPUT_BYTES=65_536;
function fail(detail:string):never{throw new ProjectApplicationError('INVALID_INPUT','casting image probe '+detail);}
function signature(bytes:Buffer):CastingImageProbe['mime']{
  if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'image/webp';
  return fail('unsupported raster signature');
}

/** Explicit host executable; construction never spawns. Read/count decoded frames, not just HTTP MIME or a file extension. */
export class FfprobeCastingImageProbe{
  private readonly config:Readonly<CastingImageProbeConfig>;
  constructor(input:CastingImageProbeConfig){this.config=captureProjectCommand(CastingImageProbeConfigSchema,input,'casting image probe installation',8192);}
  async probe(input:Uint8Array,signal:AbortSignal):Promise<CastingImageProbe>{
    signal.throwIfAborted();if(!(input instanceof Uint8Array)||input.byteLength===0||input.byteLength>MEDIA_BYTES)fail('bounded image bytes');
    const bytes=Buffer.from(input),mime=signature(bytes),config=this.config;
    const output=await new Promise<Buffer>((resolve,reject)=>{
      const chunks:Buffer[]=[];let size=0,stderrBytes=0,failed:string|null=null,finished=false;
      const args=['-v','error','-max_alloc','67108864','-threads','1','-protocol_whitelist','pipe','-codec_whitelist','png,mjpeg,webp','-count_frames','-show_entries','stream=codec_name,codec_type,width,height,nb_read_frames','-of','json','-i','pipe:0'];
      const child=spawn(config.executablePath,args,{shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
      const stop=(reason:string)=>{if(finished)return;if(!failed)failed=reason;child.kill('SIGKILL');};
      const abort=()=>stop('interrupted'),timer=setTimeout(()=>stop('time limit'),config.timeoutMs);
      signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
      const finish=(error?:string)=>{if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',abort);if(error||failed)reject(new ProjectApplicationError('INVALID_INPUT','casting image probe '+(failed??error)));else resolve(Buffer.concat(chunks,size));};
      child.on('error',()=>finish('executable unavailable'));
      child.stdout.on('data',(chunk:Buffer)=>{if(failed)return;size+=chunk.length;if(size>OUTPUT_BYTES){stop('output limit');return;}chunks.push(chunk);});
      child.stdout.on('error',()=>stop('output failed'));
      child.stderr.on('data',(chunk:Buffer)=>{stderrBytes+=chunk.length;if(stderrBytes>4096)stop('decoder diagnostics limit');});
      child.stderr.on('error',()=>stop('diagnostics failed'));
      child.stdin.on('error',()=>stop('input rejected'));
      child.on('close',code=>finish(code===0&&stderrBytes===0&&size>0?undefined:'decode failed'));
      child.stdin.end(bytes);
    });
    signal.throwIfAborted();
    let decoded:z.infer<typeof Output>;
    try{decoded=captureProjectCommand(Output,parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(output)),'casting decoded image metadata',OUTPUT_BYTES);}
    catch{fail('single decoded raster frame required');}
    const frame=decoded.streams[0]!,expected=mime==='image/png'?'png':mime==='image/jpeg'?'mjpeg':'webp';
    if(frame.codec_name!==expected||frame.width*frame.height>config.maximumPixels)fail('codec or pixel limit');
    return captureProjectCommand(CastingImageProbeSchema,{mime,width:frame.width,height:frame.height},'casting actual decoded image',1024);
  }
}
