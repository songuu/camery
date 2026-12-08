import {createHash} from 'node:crypto';
import {CueAudioCommandSchema,CueAudioReceiptSchema,CUE_AUDIO_COMMAND_BYTES,CUE_AUDIO_RECEIPT_BYTES,CUE_AUDIO_MEDIA_BYTES,resolveCueAudioBinding,type CueAudioCommand} from '@camery/ir/cue-audio-media';
import type {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema} from '@camery/ir/workbench-author-types';
import type {LocalCastingReferenceFiles} from '../anchors/casting-reference-files.js';
import {probeVoiceCastingWav} from '../anchors/voice-casting-audio.js';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import type {z} from 'zod';

/** Explicit local original WAV read. No provider, subprocess, native write, archive or new task. */
export class CueAudioMediaReader{
  private readonly readFile:LocalCastingReferenceFiles['readPinned'];
  constructor(files:Pick<LocalCastingReferenceFiles,'readPinned'>){this.readFile=files.readPinned.bind(files);}
  async read(input:{ownerScope:z.infer<typeof WorkbenchDraftOwnerSchema>;target:z.infer<typeof WorkbenchDraftTargetSchema>;head:unknown;command:CueAudioCommand}){
    const command=captureProjectCommand(CueAudioCommandSchema,input.command,'cue exact audio command',CUE_AUDIO_COMMAND_BYTES);
    let bound:ReturnType<typeof resolveCueAudioBinding>;try{bound=resolveCueAudioBinding(input.head,command);}catch{throw new ProjectApplicationError('CONFLICT','cue original adopted audio binding');}
    if(input.target.projectId!==command.expectedProjectId||projectCommandDigest(bound.head,67108864,'cue audio original package')!==command.expectedPackageDigest)throw new ProjectApplicationError('CONFLICT','cue audio exact native package');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
    try{const bytes=await this.readFile({tenantId:input.ownerScope.tenantId,projectKey:input.ownerScope.projectId,nativeTenantId:input.target.tenantId,nativeProjectId:input.target.projectId},bound.asset,controller.signal);
      if(!(bytes instanceof Uint8Array)||bytes.byteLength<44||bytes.byteLength>CUE_AUDIO_MEDIA_BYTES||createHash('sha256').update(bytes).digest('hex')!==command.sha256)throw new ProjectApplicationError('STORAGE_FAILED','cue actual complete audio bytes');
      const audio=probeVoiceCastingWav(bytes);controller.signal.throwIfAborted();const body={contractVersion:1,ownerScope:input.ownerScope,target:input.target,command,audio,meaning:'current_cue_audio_file_observed'},receipt=captureProjectCommand(CueAudioReceiptSchema,{...body,digest:projectCommandDigest(body,CUE_AUDIO_RECEIPT_BYTES)},'cue original audio observation',CUE_AUDIO_RECEIPT_BYTES);return {receipt,bytes};
    }catch(error){if(error instanceof ProjectApplicationError)throw error;throw new ProjectApplicationError('STORAGE_FAILED','cue original WAV read or complete PCM decode unavailable');}finally{clearTimeout(timer);}
  }
}
