import {ApiError} from '../api.js';
import type {CueAudioObservation} from './CueAudioMedia.js';

export interface PreparedCueAudio{cueId:string;start:number;duration:number;observation:CueAudioObservation;gain:number;fadeIn:number;fadeOut:number}
export async function decodeCueAudio(ctx:BaseAudioContext,rows:readonly PreparedCueAudio[],current:()=>boolean){
  const decoded=new Map<string,AudioBuffer>();let used=0;for(const row of rows){if(!current())throw new ApiError('CANCELLED');const sha=row.observation.receipt.audio.sha256;if(!decoded.has(sha)){const a=row.observation.receipt.audio,estimate=(Math.ceil(a.sampleFrames*ctx.sampleRate/a.sampleRate)+4096)*a.channels*4;if(used+estimate>134217728)throw new ApiError('INPUT_LIMIT');const buffer=await ctx.decodeAudioData(await row.observation.blob.arrayBuffer());used+=buffer.length*buffer.numberOfChannels*4;if(used>134217728)throw new ApiError('INPUT_LIMIT');decoded.set(sha,buffer);}if(!current())throw new ApiError('CANCELLED');}return decoded;
}
/** Live and offline playback share the same independent-cue placement and gain envelope. No time stretching or implicit crop. */
export function scheduleCueAudio(ctx:BaseAudioContext,rows:readonly PreparedCueAudio[],decoded:ReadonlyMap<string,AudioBuffer>,origin:number,base:number){
  for(const row of rows){const offset=Math.max(0,origin-row.start);if(offset>=row.duration)continue;const when=base+Math.max(0,row.start-origin),node=ctx.createBufferSource(),volume=ctx.createGain();node.buffer=decoded.get(row.observation.receipt.audio.sha256)!;node.connect(volume);volume.connect(ctx.destination);
    const level=(at:number)=>row.gain*Math.max(0,Math.min(1,row.fadeIn>0?at/row.fadeIn:1,row.fadeOut>0?(row.duration-at)/row.fadeOut:1));volume.gain.setValueAtTime(level(offset),when);
    for(const at of [...new Set([row.fadeIn,row.duration-row.fadeOut,row.duration])].filter(at=>at>offset&&at<=row.duration).sort((a,b)=>a-b))volume.gain.linearRampToValueAtTime(level(at),when+at-offset);
    node.start(when,offset,row.duration-offset);
  }
}
let rendering=false;
/** One bounded render per page. An aborted OfflineAudioContext may still finish internally; keep the lease until it settles. */
export async function renderEpisodeAudioDraft(rows:readonly PreparedCueAudio[],total:number,signal:AbortSignal){
  if(rendering)throw new ApiError('CONFLICT');if(!rows.length||!Number.isFinite(total)||total<=0)throw new ApiError('INVALID_REQUEST');
  const sampleRate=48000,channels=2,sampleFrames=Math.ceil(total*sampleRate);if(sampleFrames>8388608)throw new ApiError('INPUT_LIMIT');
  rendering=true;try{signal.throwIfAborted();const ctx=new OfflineAudioContext(channels,sampleFrames,sampleRate),decoded=await decodeCueAudio(ctx,rows,()=>!signal.aborted);signal.throwIfAborted();scheduleCueAudio(ctx,rows,decoded,0,0);const rendered=await ctx.startRendering();signal.throwIfAborted();
    const dataBytes=sampleFrames*channels*2,bytes=new Uint8Array(44+dataBytes),view=new DataView(bytes.buffer),ascii=(at:number,text:string)=>{for(let i=0;i<text.length;i++)view.setUint8(at+i,text.charCodeAt(i));};
    ascii(0,'RIFF');view.setUint32(4,36+dataBytes,true);ascii(8,'WAVE');ascii(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,channels,true);view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*channels*2,true);view.setUint16(32,channels*2,true);view.setUint16(34,16,true);ascii(36,'data');view.setUint32(40,dataBytes,true);
    const data=[rendered.getChannelData(0),rendered.getChannelData(1)];let clippedSamples=0;
    for(let frame=0;frame<sampleFrames;frame++)for(let channel=0;channel<channels;channel++){const value=data[channel]![frame]!;if(!Number.isFinite(value))throw new ApiError('BAD_RESPONSE');if(value>1||value< -1)clippedSamples++;const limited=Math.max(-1,Math.min(1,value));view.setInt16(44+(frame*channels+channel)*2,Math.round(limited<0?limited*32768:limited*32767),true);}
    signal.throwIfAborted();const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');signal.throwIfAborted();
    return {blob:new Blob([bytes],{type:'audio/wav'}),media:{mime:'audio/wav' as const,codec:'pcm_s16le' as const,sampleRate,channels,sampleFrames,bytes:bytes.byteLength,sha256,clippedSamples,tailRounding:'ceil_to_output_sample_frame' as const}};
  }finally{rendering=false;}
}
