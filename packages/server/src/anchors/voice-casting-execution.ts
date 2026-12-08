import {z} from 'zod';
import {Allocation} from '@camery/agents';
import type {PoolClient} from 'pg';
import type {HttpTransport} from '@camery/model-modes';
import {VoiceCastingPreparationSchema,type VoiceCastingPreparation} from '@camery/ir/voice-casting';
import {VoiceCastingTaskReferenceSchema,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {VoiceCastingAudioMismatchReasonSchema} from '@camery/ir/voice-casting-progress';
import {VoiceCastingRecordSchema,type VoiceCastingRecord} from './voice-casting-record.js';
import {VoiceCastingLaunchRecordSchema} from './voice-casting-launch-record.js';
import {VoiceCastingAudioProbeSchema,type VoiceCastingAudioProbe} from './voice-casting-audio.js';
import {VoiceCastingRemoteFileSchema,type VoiceCastingTerminal} from './voice-casting-output.js';
// Same physical connection/permit envelope as image casting; audio reference and archive evidence stay separate.
import {CastingConnectionBindingSchema,CastingPermitSchema,CastingPermitReleaseSchema,CastingSubmissionSchema,type CastingConnectionBinding,type CastingPermit,type CastingSubmission} from './casting-execution.js';

export {CastingConnectionBindingSchema as VoiceCastingConnectionBindingSchema,CastingPermitSchema as VoiceCastingPermitSchema,CastingPermitReleaseSchema as VoiceCastingPermitReleaseSchema,CastingSubmissionSchema as VoiceCastingSubmissionSchema};
export type VoiceCastingConnectionBinding=CastingConnectionBinding;
export type VoiceCastingPermit=CastingPermit;
export type VoiceCastingSubmission=CastingSubmission;
export type VoiceCastingReleaseEvidence=Extract<VoiceCastingSubmission,{state:'not_submitted'}>|VoiceCastingTerminal;
export const VOICE_CASTING_FRAME_BYTES=22_020_096;
const p=VoiceCastingPreparationSchema.shape,Hash=p.digest,Id=p.tenantId,Stable=p.preparationId;
export const VoiceCastingExecutionFrameSchema=z.strictObject({record:VoiceCastingRecordSchema,launch:VoiceCastingLaunchRecordSchema,allocation:Allocation});
export const VoiceCastingReferenceTransferSchema=z.strictObject({taskId:Id,asset:p.references.element.shape.asset,role:p.references.element.shape.role,rank:p.references.element.shape.rank,slot:p.references.element.shape.slot,bindingDigest:Hash,plannedInputName:p.references.element.shape.plannedInputName,sha256:Hash,bytes:z.int().min(44).max(67_108_864),audio:VoiceCastingAudioProbeSchema,digest:Hash})
  .refine(value=>value.asset.mediaType==='audio'&&value.sha256===value.asset.sha256&&value.audio.sha256===value.sha256&&value.audio.bytes===value.bytes&&value.audio.peakMagnitude>0);
export type VoiceCastingReferenceTransfer=z.infer<typeof VoiceCastingReferenceTransferSchema>;
export {VoiceCastingAudioMismatchReasonSchema};
export const VoiceCastingArchiveSchema=z.strictObject({contractVersion:z.literal(1),reference:VoiceCastingTaskReferenceSchema,taskId:Id,candidateId:Stable,requestDigest:Hash,bindingDigest:Hash,promptId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/),outputNodeId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/),remoteFile:VoiceCastingRemoteFileSchema,
  media:z.strictObject({objectKey:Id,sha256:Hash,bytes:z.int().min(44).max(67_108_864),audio:VoiceCastingAudioProbeSchema}),specification:z.enum(['matched','mismatch']),reasons:z.array(VoiceCastingAudioMismatchReasonSchema).max(4),archivedAt:z.iso.datetime({precision:3}),digest:Hash})
  .refine(value=>value.media.sha256===value.media.audio.sha256&&value.media.bytes===value.media.audio.bytes&&new Set(value.reasons).size===value.reasons.length&&(value.specification==='matched'?value.reasons.length===0:value.reasons.length>0));
export type VoiceCastingArchive=z.infer<typeof VoiceCastingArchiveSchema>;
export function voiceCastingExecutionKey(reference:VoiceCastingTaskReference){return {tenantId:reference.tenantId,projectKey:reference.projectKey,preparationId:reference.preparationId,subjectId:reference.subjectId,authorId:reference.authorId,target:{tenantId:reference.nativeTenantId,projectId:reference.nativeProjectId}};}

/** Required trusted adapters. No default transfer, capacity or archive success implementation is supplied. */
export interface VoiceCastingExecutionPorts{
  source:{load(reference:VoiceCastingTaskReference,signal:AbortSignal):Promise<unknown>;isCurrent(reference:VoiceCastingTaskReference,record:VoiceCastingRecord,signal:AbortSignal):Promise<boolean>;assertResumeInTransaction?(client:PoolClient,reference:VoiceCastingTaskReference,signal:AbortSignal):Promise<void>};
  connections:{resolve(reference:VoiceCastingTaskReference,record:VoiceCastingRecord,signal:AbortSignal):Promise<{binding:unknown;mode:unknown;transport:HttpTransport}>};
  permits:{acquire(input:{binding:VoiceCastingConnectionBinding;taskId:string;candidateId:string},signal:AbortSignal):Promise<unknown>;assertActive(permit:VoiceCastingPermit,binding:VoiceCastingConnectionBinding,signal:AbortSignal):Promise<void>;release(permit:VoiceCastingPermit,evidence:VoiceCastingReleaseEvidence,signal:AbortSignal):Promise<unknown>};
  references:{stage(input:{reference:VoiceCastingTaskReference;taskId:string;binding:VoiceCastingConnectionBinding;asset:VoiceCastingPreparation['references'][number]},signal:AbortSignal):Promise<unknown>;assertAvailable(transfer:VoiceCastingReferenceTransfer,binding:VoiceCastingConnectionBinding,signal:AbortSignal):Promise<void>};
  media:{archive(input:{reference:VoiceCastingTaskReference;taskId:string;candidateId:string;requestDigest:string;binding:VoiceCastingConnectionBinding;terminal:VoiceCastingTerminal;audio:VoiceCastingAudioProbe;bytes:Uint8Array;specification:'matched'|'mismatch';reasons:Array<z.infer<typeof VoiceCastingAudioMismatchReasonSchema>>},signal:AbortSignal):Promise<unknown>;read(input:{reference:VoiceCastingTaskReference;taskId:string;candidateId:string},signal:AbortSignal):Promise<{receipt:unknown;bytes:Uint8Array}>};
}
function bound<Owner,Key extends keyof Owner>(owner:Owner,key:Key):Owner[Key]{const value=owner[key];if(typeof value!=='function')throw new TypeError('Voice casting requires complete trusted execution adapters');return value.bind(owner) as Owner[Key];}
/** Capture callback identity before any suspension; a host cannot retarget a pending attempt by replacing methods. */
export function captureVoiceCastingExecutionPorts(input:VoiceCastingExecutionPorts):VoiceCastingExecutionPorts{
  return Object.freeze({source:Object.freeze({load:bound(input.source,'load'),isCurrent:bound(input.source,'isCurrent'),...(input.source.assertResumeInTransaction?{assertResumeInTransaction:bound(input.source,'assertResumeInTransaction')}:{})}),
    connections:Object.freeze({resolve:bound(input.connections,'resolve')}),permits:Object.freeze({acquire:bound(input.permits,'acquire'),assertActive:bound(input.permits,'assertActive'),release:bound(input.permits,'release')}),references:Object.freeze({stage:bound(input.references,'stage'),assertAvailable:bound(input.references,'assertAvailable')}),media:Object.freeze({archive:bound(input.media,'archive'),read:bound(input.media,'read')})});
}
