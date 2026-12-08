import {z} from 'zod';
import type {PoolClient} from 'pg';
import type {HttpTransport} from '@camery/model-modes';
import {AnchorCastingPreparationSchema} from '@camery/ir/anchor-casting';
import {AnchorCastingImageSummarySchema} from '@camery/ir/anchor-casting-progress';
import {AnchorCastingTaskReferenceSchema,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {Allocation} from '@camery/agents';
import {CastingRecordSchema,type CastingRecord} from './casting-record.js';
import {CastingLaunchRecordSchema} from './casting-launch-record.js';

const p=AnchorCastingPreparationSchema.shape,Hash=p.digest,Id=p.tenantId,StableId=p.preparationId;
export const CastingExecutionFrameSchema=z.strictObject({record:CastingRecordSchema,launch:CastingLaunchRecordSchema,allocation:Allocation});
/** Physical connection identity is captured before the first effect and must match again on replay. No credential values. */
export const CastingConnectionBindingSchema=z.strictObject({contractVersion:z.literal(1),tenantId:Id,projectKey:Id,connectionId:Id,mode:p.profile.shape.mode,profileDigest:Hash,physicalConnectionDigest:Hash,connectionConfigurationDigest:Hash.optional(),maximumConcurrentJobs:z.int().min(1).max(64),digest:Hash});
export type CastingConnectionBinding=z.infer<typeof CastingConnectionBindingSchema>;
export const CastingPermitSchema=z.strictObject({id:Id,taskId:Id,candidateId:StableId,bindingDigest:Hash,state:z.literal('held'),digest:Hash});
export type CastingPermit=z.infer<typeof CastingPermitSchema>;
export const CastingPermitReleaseSchema=CastingPermitSchema.omit({state:true,digest:true}).extend({state:z.literal('released'),evidenceDigest:Hash,reason:z.enum(['not_submitted','terminal']),digest:Hash});
const Image=AnchorCastingImageSummarySchema;
export const CastingImageProbeSchema=Image;
export type CastingImageProbe=z.infer<typeof Image>;
export const CastingReferenceTransferSchema=z.strictObject({taskId:Id,asset:p.references.element.shape.asset,slot:p.references.element.shape.slot,bindingDigest:Hash,plannedInputName:p.references.element.shape.plannedInputName,sha256:Hash,bytes:z.int().positive().max(67_108_864),image:Image,digest:Hash});
export type CastingReferenceTransfer=z.infer<typeof CastingReferenceTransferSchema>;
export const CastingSubmissionSchema=z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('submitted'),candidateId:StableId,requestDigest:Hash,bindingDigest:Hash,promptId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/),callKey:Id,stepKey:Id}),
  z.strictObject({state:z.literal('not_submitted'),candidateId:StableId,requestDigest:Hash,bindingDigest:Hash,reason:z.string().min(1).max(128)})
]);
export type CastingSubmission=z.infer<typeof CastingSubmissionSchema>;
const File=z.strictObject({filename:z.string().min(1).max(255),subfolder:z.string().max(1000),type:z.enum(['output','temp'])});
export const CastingTerminalSchema=z.strictObject({candidateId:StableId,promptId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/),bindingDigest:Hash,state:z.enum(['remote_succeeded','remote_failed','rejected_output']),file:File.nullable(),observedFiles:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),reason:z.string().min(1).max(128).nullable(),digest:Hash});
export type CastingTerminal=z.infer<typeof CastingTerminalSchema>;
export type CastingReleaseEvidence=Extract<CastingSubmission,{state:'not_submitted'}>|CastingTerminal;
export const CastingArchiveSchema=z.strictObject({contractVersion:z.literal(1),reference:AnchorCastingTaskReferenceSchema,taskId:Id,candidateId:StableId,requestDigest:Hash,bindingDigest:Hash,promptId:z.string().min(1).max(200),remoteFile:File,
  media:z.strictObject({objectKey:Id,sha256:Hash,bytes:z.int().positive().max(67_108_864),image:Image}),specification:z.enum(['matched','mismatch']),archivedAt:z.iso.datetime({precision:3}),digest:Hash});
export type CastingArchive=z.infer<typeof CastingArchiveSchema>;

/** Required trusted-host adapters. Returning a receipt requires actual byte, permit or storage evidence; no default success stubs. */
export interface CastingExecutionPorts{
  source:{load(reference:AnchorCastingTaskReference,signal:AbortSignal):Promise<unknown>;isCurrent(reference:AnchorCastingTaskReference,record:CastingRecord,signal:AbortSignal):Promise<boolean>;assertResumeInTransaction?(client:PoolClient,reference:AnchorCastingTaskReference,signal:AbortSignal):Promise<void>};
  connections:{resolve(reference:AnchorCastingTaskReference,record:CastingRecord,signal:AbortSignal):Promise<{binding:unknown;mode:unknown;transport:HttpTransport}>};
  permits:{acquire(input:{binding:CastingConnectionBinding;taskId:string;candidateId:string},signal:AbortSignal):Promise<unknown>;assertActive(permit:CastingPermit,binding:CastingConnectionBinding,signal:AbortSignal):Promise<void>;release(permit:CastingPermit,evidence:CastingReleaseEvidence,signal:AbortSignal):Promise<unknown>};
  references:{stage(input:{reference:AnchorCastingTaskReference;taskId:string;binding:CastingConnectionBinding;asset:AnchorCastingPreparationSchemaType['references'][number]},signal:AbortSignal):Promise<unknown>;assertAvailable(transfer:CastingReferenceTransfer,binding:CastingConnectionBinding,signal:AbortSignal):Promise<void>};
  media:{probe(bytes:Uint8Array,signal:AbortSignal):Promise<unknown>;archive(input:{reference:AnchorCastingTaskReference;taskId:string;candidateId:string;requestDigest:string;binding:CastingConnectionBinding;terminal:CastingTerminal;sha256:string;image:CastingImageProbe;bytes:Uint8Array;specification:'matched'|'mismatch'},signal:AbortSignal):Promise<unknown>;read(input:{reference:AnchorCastingTaskReference;taskId:string;candidateId:string},signal:AbortSignal):Promise<{receipt:unknown;bytes:Uint8Array}>};
}
type AnchorCastingPreparationSchemaType=z.infer<typeof AnchorCastingPreparationSchema>;
