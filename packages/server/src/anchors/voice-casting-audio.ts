import {createHash} from 'node:crypto';
import {z} from 'zod';
import {VoiceCastingAudioSpecSchema} from '@camery/ir/voice-casting';
import {VoiceCastingAudioSummarySchema,VOICE_CASTING_MEDIA_BYTES} from '@camery/ir/voice-casting-media';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {VoiceCastingPreparationError} from './voice-casting-contracts.js';

export const VOICE_CASTING_AUDIO_BYTES=VOICE_CASTING_MEDIA_BYTES;
export const VoiceCastingAudioProbeSchema=VoiceCastingAudioSummarySchema;
export type VoiceCastingAudioProbe=z.infer<typeof VoiceCastingAudioProbeSchema>;
function fail(context:string):never{throw new VoiceCastingPreparationError('INVALID_INPUT','actual PCM16 WAV '+context);}

/** Complete RIFF/WAVE PCM16 decode from captured bytes. MIME, extension and header-only duration are not evidence. */
export function probeVoiceCastingWav(input:Uint8Array):VoiceCastingAudioProbe{
  if(!(input instanceof Uint8Array)||input.byteLength<44||input.byteLength>VOICE_CASTING_AUDIO_BYTES)fail('byte budget');
  const bytes=Buffer.from(input);
  if(!bytes.subarray(0,4).equals(Buffer.from('RIFF','latin1'))||!bytes.subarray(8,12).equals(Buffer.from('WAVE','latin1'))||bytes.readUInt32LE(4)+8!==bytes.length)fail('complete RIFF envelope');
  let offset=12,format:{sampleRate:number;channels:number;blockAlign:number}|null=null,data:{offset:number;length:number}|null=null;
  while(offset<bytes.length){
    if(offset+8>bytes.length)fail('truncated chunk header');
    const kind=bytes.toString('latin1',offset,offset+4),length=bytes.readUInt32LE(offset+4),start=offset+8,end=start+length,padded=end+(length%2);
    if(end>bytes.length||padded>bytes.length)fail('truncated chunk payload');
    if(kind==='fmt '){
      if(format!==null||!((length===16)||(length===18&&bytes.readUInt16LE(start+16)===0)))fail('one plain PCM format chunk required');
      const codec=bytes.readUInt16LE(start),channels=bytes.readUInt16LE(start+2),sampleRate=bytes.readUInt32LE(start+4),byteRate=bytes.readUInt32LE(start+8),blockAlign=bytes.readUInt16LE(start+12),bits=bytes.readUInt16LE(start+14);
      if(codec!==1||bits!==16||channels<1||channels>2||sampleRate<8000||sampleRate>192000||blockAlign!==channels*2||byteRate!==sampleRate*blockAlign)fail('unsupported codec or inconsistent PCM layout');
      format={channels,sampleRate,blockAlign};
    }else if(kind==='data'){
      if(data!==null||length===0)fail('one nonempty sample-data chunk required');data={offset:start,length};
    }
    offset=padded;
  }
  if(!format||!data||data.length%format.blockAlign!==0)fail('complete aligned sample frames');
  let peakMagnitude=0;for(let index=data.offset;index<data.offset+data.length;index+=2)peakMagnitude=Math.max(peakMagnitude,Math.abs(bytes.readInt16LE(index)));
  const sampleFrames=data.length/format.blockAlign;
  return captureProjectCommand(VoiceCastingAudioProbeSchema,{mime:'audio/wav',codec:'pcm_s16le',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,sampleRate:format.sampleRate,channels:format.channels,sampleFrames,durationSeconds:sampleFrames/format.sampleRate,peakMagnitude},'actual decoded voice audio',4096);
}

/** Measured postcondition only; it cannot promise that the model will honor the requested specification. */
export function voiceCastingAudioSpecification(input:VoiceCastingAudioProbe,specification:z.infer<typeof VoiceCastingAudioSpecSchema>){
  const audio=captureProjectCommand(VoiceCastingAudioProbeSchema,input,'voice decoded sample evidence',4096),expected=captureProjectCommand(VoiceCastingAudioSpecSchema,specification,'voice requested audio specification',4096);
  const reasons:Array<'SAMPLE_RATE_MISMATCH'|'CHANNEL_COUNT_MISMATCH'|'DURATION_LIMIT_EXCEEDED'|'SILENT_AUDIO'>=[];
  if(audio.sampleRate!==expected.sampleRate)reasons.push('SAMPLE_RATE_MISMATCH');if(audio.channels!==expected.channels)reasons.push('CHANNEL_COUNT_MISMATCH');
  // Integer sample-frame comparison avoids using a rounded display duration to decide the limit.
  if(audio.sampleFrames>expected.maximumSeconds*audio.sampleRate)reasons.push('DURATION_LIMIT_EXCEEDED');if(audio.peakMagnitude===0)reasons.push('SILENT_AUDIO');
  return Object.freeze({specification:reasons.length===0?'matched' as const:'mismatch' as const,reasons:Object.freeze(reasons)});
}
