import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {StableId} from '@camery/ir';
import {AnchorAssetSchema,AnchorKindSchema} from '@camery/ir/anchors';
import {AnchorNativePrepareCommandSchema} from '@camery/ir/anchor-native-http';
import {WorkbenchUpgradeSchema,WorkbenchStateSchema,WorkbenchAdoptSchema,WorkbenchRejectSchema} from '@camery/ir/workbench';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const ANCHOR_PENDING_FILE_BYTES=2_097_152;
const Scope=z.strictObject({tenantId:IntakeIdSchema,userId:IntakeIdSchema,projectId:IntakeIdSchema});
const Baseline=z.strictObject({nativeProjectId:StableId,actorId:StableId,schemaVersion:WorkbenchStateSchema.shape.schemaVersion,snapshotRevision:WorkbenchStateSchema.shape.snapshotRevision,writeVersion:WorkbenchStateSchema.shape.writeVersion});
const Upgrade=WorkbenchUpgradeSchema.safeExtend({expectedProjectId:StableId});
const Intent=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('anchor'),command:AnchorNativePrepareCommandSchema}),
  z.strictObject({kind:z.literal('upgrade'),command:Upgrade}),
  z.strictObject({kind:z.literal('upgrade_adopt'),candidateId:StableId,requestId:IntakeIdSchema,command:WorkbenchAdoptSchema}),
  z.strictObject({kind:z.literal('upgrade_reject'),candidateId:StableId,requestId:IntakeIdSchema,command:WorkbenchRejectSchema})
]);
const Pending=z.strictObject({schema:z.literal('camery.anchor-native-pending/local-v1'),scope:Scope,baseline:Baseline,intent:Intent}).superRefine((value,context)=>{
  const {baseline,intent}=value,command=intent.command;
  if(command.expectedSnapshotRevision!==baseline.snapshotRevision||command.expectedWriteVersion!==baseline.writeVersion||
    (intent.kind==='anchor'?baseline.schemaVersion!=='0.9.0-draft':baseline.schemaVersion==='0.9.0-draft'))context.addIssue({code:'custom',message:'Original native anchor command and baseline do not match'});
  if(intent.kind==='anchor'||intent.kind==='upgrade'){
    if(intent.command.expectedProjectId!==baseline.nativeProjectId)context.addIssue({code:'custom',message:'Native project binding'});
  }else if(intent.command.scope.kind!=='project'||intent.command.scope.id!==baseline.nativeProjectId)context.addIssue({code:'custom',message:'Upgrade decision requires the original native project scope'});
});
export type AnchorNativePending=z.infer<typeof Pending>;
export type AnchorNativeScope=z.infer<typeof Scope>;
const LocalRoot=z.strictObject({id:StableId,version:WorkbenchStateSchema.shape.snapshotRevision,kind:AnchorKindSchema,label:z.string().min(1).max(256),description:z.string().max(16_384),asset:AnchorAssetSchema.nullable()});
export type AnchorLocalRoot=z.infer<typeof LocalRoot>;
const Offer=Scope.extend({source:LocalRoot});
export type AnchorRootOffer=z.infer<typeof Offer>&{sequence:number};
const Navigation=Scope.extend({nativeProjectId:StableId,candidateId:StableId,applicationId:IntakeIdSchema});
export type AnchorCandidateNavigation=z.infer<typeof Navigation>&{sequence:number};

export function captureAnchorNativePending(input:unknown):AnchorNativePending{
  try{const value=Pending.parse(snapshotJson(input,1_048_576,256));freezeScreenplayPreparation(value);return value;}
  catch{throw new ApiError('INVALID_REQUEST');}
}
export function captureAnchorLocalRoot(input:unknown):AnchorLocalRoot{
  try{const value=LocalRoot.parse(snapshotJson(input,131_072,16));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export function captureAnchorRootOffer(input:unknown):z.infer<typeof Offer>{
  try{const value=Offer.parse(snapshotJson(input,262_144,16));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export function captureAnchorCandidateNavigation(input:unknown):z.infer<typeof Navigation>{
  try{const value=Navigation.parse(snapshotJson(input,8192,16));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export function readAnchorNativePending(bytes:Uint8Array):AnchorNativePending{
  if(bytes.byteLength>ANCHOR_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  return captureAnchorNativePending(input);
}
export function exportAnchorNativePending(input:AnchorNativePending):void{
  const entry=captureAnchorNativePending(input),blob=new Blob([JSON.stringify(entry)],{type:'application/json;charset=utf-8'});
  if(blob.size>ANCHOR_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download='anchor-native-pending.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
export function sameAnchorScope(left:AnchorNativeScope,right:AnchorNativeScope|null):boolean{return !!right&&left.tenantId===right.tenantId&&left.userId===right.userId&&left.projectId===right.projectId;}
