import {realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {z} from 'zod';
import {Asset} from '@camery/ir';
import {VoiceCastingTaskReferenceSchema,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingConnectionBindingSchema,type VoiceCastingConnectionBinding} from './voice-casting-execution.js';
import {probeVoiceCastingWav} from './voice-casting-audio.js';
import {LocalVoiceCastingReferenceFiles} from './voice-casting-reference-files.js';
import {publishCastingFile} from './casting-file-publication.js';

const p=VoiceCastingConnectionBindingSchema.shape;
export const VoiceCastingInputFilesSchema=z.strictObject({schema:z.literal('camery.voice-casting-input-files/v1'),tenantId:p.tenantId,connections:z.array(z.strictObject({connectionId:p.connectionId,physicalConnectionDigest:p.physicalConnectionDigest,connectionConfigurationDigest:p.digest,directory:z.string().min(1).max(4096).refine(value=>path.isAbsolute(value)&&!/[\0\r\n]/.test(value))})).max(64).refine(values=>new Set(values.map(value=>value.connectionId)).size===values.length&&new Set(values.map(value=>value.physicalConnectionDigest)).size===values.length)});
export type VoiceCastingInputFiles=z.infer<typeof VoiceCastingInputFilesSchema>;
/** Shared/local ComfyUI input directories require an explicit physical binding. No guessed audio upload endpoint. */
export class LocalVoiceCastingInputFiles{
  private readonly config:VoiceCastingInputFiles;
  constructor(input:VoiceCastingInputFiles){this.config=captureProjectCommand(VoiceCastingInputFilesSchema,input,'voice installed Comfy input roots',1_048_576);}
  async stage(referenceInput:VoiceCastingTaskReference,bindingInput:VoiceCastingConnectionBinding,filename:string,inputBytes:Uint8Array,signal:AbortSignal):Promise<void>{
    const reference=captureProjectCommand(VoiceCastingTaskReferenceSchema,referenceInput,'voice input publication owner',8192),binding=captureProjectCommand(VoiceCastingConnectionBindingSchema,bindingInput,'voice input physical connection',16_384),{digest,...body}=binding,root=this.config.connections.find(value=>value.connectionId===binding.connectionId);
    if(reference.tenantId!==this.config.tenantId||binding.tenantId!==reference.tenantId||binding.projectKey!==reference.projectKey||digest!==projectCommandDigest(body,16_384)||!root||root.physicalConnectionDigest!==binding.physicalConnectionDigest||root.connectionConfigurationDigest!==binding.connectionConfigurationDigest)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice exact installed Comfy input root');
    const audio=probeVoiceCastingWav(inputBytes),bytes=new Uint8Array(inputBytes);if(filename!==`camery-voice-${audio.sha256}.wav`||audio.peakMagnitude===0)throw new ProjectApplicationError('CONFLICT','voice complete reference bytes and input name');signal.throwIfAborted();
    try{
      const directory=await realpath(root.directory);if(!(await stat(directory)).isDirectory())throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice installed input directory');await publishCastingFile(path.join(directory,filename),bytes,directory,signal);
      // This is a physical readback descriptor only; it is never installed as a native Asset.
      const descriptor=Asset.parse({id:reference.preparationId,version:1,description:'Original voice input readback',media_type:'audio',origin:'generated',consent_ref:null,status:'ready',file:{path:filename,sha256:audio.sha256,mime_type:'audio/wav'}}),reader=new LocalVoiceCastingReferenceFiles({schema:'camery.voice-casting-reference-files/v1',tenantId:reference.tenantId,projects:[{projectKey:reference.projectKey,nativeTenantId:reference.nativeTenantId,nativeProjectId:reference.nativeProjectId,directory}]});
      const actual=probeVoiceCastingWav(await reader.read(reference,descriptor,signal));if(projectCommandDigest(actual,4096)!==projectCommandDigest(audio,4096))throw new ProjectApplicationError('CONFLICT','voice input actual local readback');signal.throwIfAborted();
    }catch(problem){if(signal.aborted)signal.throwIfAborted();if(problem instanceof ProjectApplicationError)throw problem;throw new ProjectApplicationError('STORAGE_FAILED','voice input publication and readback');}
  }
}
