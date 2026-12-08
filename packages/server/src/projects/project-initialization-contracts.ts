import {z} from 'zod';
import {StableId} from '@camery/ir';
import {ProjectInitializationScopeSchema,ProjectInitializationPlanProjectSchema} from '@camery/ir/project-initialization-plan';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';

const nativeId=StableId.refine(value=>value.length===26),hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export {ProjectInitializationScopeSchema};
export type ProjectInitializationScope=z.infer<typeof ProjectInitializationScopeSchema>;
export const ProjectInitializationCommandSchema=ProjectInitializationPlanProjectSchema.extend({expectedBindingDigest:hash});
export type ProjectInitializationCommand=z.infer<typeof ProjectInitializationCommandSchema>;
export const ProjectInitializationBindingSchema=ProjectInitializationScopeSchema.extend({version:z.literal(1),nativeTenantId:nativeId,nativeActorId:nativeId,template:z.literal('studio-fiction-empty-v1'),availability:z.literal('unbound_project'),readOnly:z.literal(true),bindingDigest:hash});
export type ProjectInitializationBinding=z.infer<typeof ProjectInitializationBindingSchema>;
export const ProjectInitializationRecordSchema=ProjectInitializationScopeSchema.extend({version:z.literal(1),command:ProjectInitializationCommandSchema,commandDigest:hash,binding:ProjectInitializationBindingSchema,nativeProjectId:nativeId,packageId:nativeId,initialSchemaVersion:z.literal('0.8.0-draft'),initialSnapshotRevision:z.literal(1),initialWriteVersion:z.literal(1),snapshotDigest:hash,registeredAt:z.iso.datetime({precision:3}),sourceStatus:z.literal('historical_project_initialization'),recordDigest:hash}).refine(value=>value.tenantId===value.binding.tenantId&&value.projectKey===value.binding.projectKey&&value.subjectId===value.binding.subjectId&&value.command.expectedBindingDigest===value.binding.bindingDigest&&value.nativeProjectId!==value.packageId);
export type ProjectInitializationRecord=z.infer<typeof ProjectInitializationRecordSchema>;
export function initializationDigest(input:unknown):string{return projectCommandDigest(input,32768,'project initialization digest');}
export function captureInitializationScope(input:unknown):ProjectInitializationScope{return captureProjectCommand(ProjectInitializationScopeSchema,input,'project initialization scope',8192);}
export function captureInitializationCommand(input:unknown):ProjectInitializationCommand{return captureProjectCommand(ProjectInitializationCommandSchema,input,'project initialization command',8192);}
export function captureInitializationRecord(input:unknown):ProjectInitializationRecord{
  try{const record=captureProjectCommand(ProjectInitializationRecordSchema,input,'stored project initialization',32768),{recordDigest,...body}=record,{bindingDigest,...binding}=record.binding;if(initializationDigest(body)!==recordDigest||initializationDigest(record.command)!==record.commandDigest||initializationDigest(binding)!==bindingDigest)throw new Error();return record;}catch{throw new ProjectApplicationError('STORAGE_FAILED','stored project initialization integrity');}
}
