import {z} from 'zod';
import {StableId} from '@camery/ir';
import type {RemoteJob} from '@camery/model-modes';
import {ModelError} from '@camery/model-modes';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';

const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Name=z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/);
// oxlint-disable-next-line eslint/no-control-regex -- Remote output filenames and subfolders must reject control characters.
export const VoiceCastingRemoteFileSchema=z.strictObject({filename:z.string().min(1).max(255).refine(value=>value.isWellFormed()&&!/[/\\%:\x00-\x1f\x7f]/.test(value)&&value!=='.'&&value!=='..'),subfolder:z.string().max(1000).refine(value=>value.isWellFormed()&&!/[\\%:\x00-\x1f\x7f]/.test(value)&&!value.startsWith('/')&&!value.split('/').some(part=>part==='.'||part==='..')),type:z.enum(['output','temp'])});
const Binding=z.strictObject({candidateId:StableId,requestDigest:Hash,bindingDigest:Hash,promptId:Name,outputNodeId:Name});
export const VoiceCastingTerminalSchema=Binding.extend({state:z.enum(['remote_failed','remote_succeeded','rejected_output']),file:VoiceCastingRemoteFileSchema.nullable(),observedAudio:z.int().nonnegative().max(100_000).nullable(),reason:z.enum(['REMOTE_EXECUTION_FAILED','AUDIO_OUTPUT_MISSING','AUDIO_OUTPUT_COUNT_MISMATCH','AUDIO_OUTPUT_DESCRIPTOR_MISMATCH']).nullable(),digest:Hash})
  .refine(value=>value.state==='remote_succeeded'?value.file!==null&&value.observedAudio===1&&value.reason===null:value.file===null&&value.reason!==null);
export type VoiceCastingTerminal=z.infer<typeof VoiceCastingTerminalSchema>;
function sameFile(a:z.infer<typeof VoiceCastingRemoteFileSchema>,b:z.infer<typeof VoiceCastingRemoteFileSchema>){return a.filename===b.filename&&a.subfolder===b.subfolder&&a.type===b.type;}

/** Only the installed output node's authoritative history audio entry is selected. Bytes still require actual decoding/archive. */
export function voiceCastingTerminal(input:RemoteJob,expected:z.infer<typeof Binding>):VoiceCastingTerminal|null{
  const binding=captureProjectCommand(Binding,expected,'original voice output binding',4096),job=captureProjectCommand(z.strictObject({id:Name,state:z.enum(['queued','running','remote_succeeded','failed','unknown']),result:z.json().optional()}),input,'actual Comfy voice history',1_048_576);
  if(job.id!==binding.promptId)throw new ModelError('VOICE_PROMPT_MISMATCH','voice terminal history','not_applicable');
  if(job.state!=='failed'&&job.state!=='remote_succeeded')return null;
  let state:VoiceCastingTerminal['state']='remote_failed',file:VoiceCastingTerminal['file']=null,observedAudio:number|null=null,reason:VoiceCastingTerminal['reason']='REMOTE_EXECUTION_FAILED';
  if(job.state==='remote_succeeded'){
    state='rejected_output';reason='AUDIO_OUTPUT_MISSING';
    const result=job.result&&typeof job.result==='object'&&!Array.isArray(job.result)?job.result:null;
    const outputs=result?.['outputs'],nodes=outputs&&typeof outputs==='object'&&!Array.isArray(outputs)?outputs:null,node=nodes?.[binding.outputNodeId],audio=node&&typeof node==='object'&&!Array.isArray(node)?node['audio']:null;
    if(Array.isArray(audio)){
      observedAudio=audio.length;reason='AUDIO_OUTPUT_COUNT_MISMATCH';
      if(audio.length===1){
        const parsed=VoiceCastingRemoteFileSchema.safeParse(audio[0]),files=result?.['files'];reason='AUDIO_OUTPUT_DESCRIPTOR_MISMATCH';
        if(parsed.success&&Array.isArray(files)&&files.some(value=>{const candidate=VoiceCastingRemoteFileSchema.safeParse(value);return candidate.success&&sameFile(candidate.data,parsed.data);})){file=parsed.data;state='remote_succeeded';reason=null;}
      }
    }
  }
  const body={...binding,state,file,observedAudio,reason};
  return captureProjectCommand(VoiceCastingTerminalSchema,{...body,digest:projectCommandDigest(body,8192,'voice terminal checkpoint')},'voice terminal checkpoint',8192);
}
