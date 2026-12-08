import {z} from 'zod';
import {Asset} from '@camery/ir';
import {VoiceCastingTaskReferenceSchema,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {CastingReferenceFilesSchema,LocalCastingReferenceFiles} from './casting-reference-files.js';

export const VoiceCastingReferenceFilesSchema=CastingReferenceFilesSchema.extend({schema:z.literal('camery.voice-casting-reference-files/v1')});
export type VoiceCastingReferenceFiles=z.infer<typeof VoiceCastingReferenceFilesSchema>;
/** The same bounded, inode-checked pinned-file reader as image casting, explicitly configured for audio. */
export class LocalVoiceCastingReferenceFiles{
  private readonly reader:LocalCastingReferenceFiles;
  constructor(input:VoiceCastingReferenceFiles){const config=captureProjectCommand(VoiceCastingReferenceFilesSchema,input,'voice reference project roots',1_048_576);this.reader=new LocalCastingReferenceFiles({...config,schema:'camery.anchor-casting-reference-files/v1'},{mediaType:'audio'});}
  async read(reference:VoiceCastingTaskReference,asset:z.infer<typeof Asset>,signal:AbortSignal):Promise<Uint8Array>{return this.reader.read(captureProjectCommand(VoiceCastingTaskReferenceSchema,reference,'voice reference file owner',8192),asset,signal);}
}
