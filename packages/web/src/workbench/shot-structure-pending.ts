import {z} from 'zod';
import {StableId} from '@camery/ir';
import {WorkbenchStateSchema,WorkbenchCandidateDetailSchema} from '@camery/ir/workbench';
import {StoryboardWorkbenchSchema,STORYBOARD_WORKBENCH_BYTES,storyboardWorkbenchMatches} from '@camery/ir/storyboard-workbench';
import {ShotStructureCommandSchema,shotStructureQuery,buildShotStructure} from '@camery/ir/shot-structure';
import {shotStructureCandidateMatches} from '@camery/ir/shot-structure-match';
import {snapshotJson} from '@camery/methods/json';
import {ShotStructureScopeSchema} from './shot-structure-draft.js';
import {ApiError} from '../api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from '../screenplay-prepare-pending.js';

export const SHOT_STRUCTURE_PENDING_BYTES=12582912;
const Pending=z.strictObject({schema:z.literal('camery.shot-structure-pending/local-v1'),scope:ShotStructureScopeSchema,actorId:StableId,baseline:WorkbenchStateSchema,projection:StoryboardWorkbenchSchema,command:ShotStructureCommandSchema})
  .refine(value=>{const b=value.baseline,c=value.command,p=value.projection;return b.schemaVersion==='0.9.0-draft'&&b.projectKey===value.scope.projectId&&p.rhythm.source.projectKey===value.scope.projectId&&b.projectId===c.expectedProjectId&&b.snapshotRevision===c.expectedSnapshotRevision&&b.writeVersion===c.expectedWriteVersion&&b.actorId===value.actorId&&p.digest===c.projectionDigest&&storyboardWorkbenchMatches(shotStructureQuery(c),p);});
export type ShotStructurePending=z.infer<typeof Pending>;
export function captureStructurePending(input:unknown):ShotStructurePending{try{const value=Pending.parse(snapshotJson(input,SHOT_STRUCTURE_PENDING_BYTES,65536));snapshotJson(value.projection,STORYBOARD_WORKBENCH_BYTES,65536);buildShotStructure(value.projection,value.command);freezeScreenplayPreparation(value);return value;}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('INVALID_REQUEST');}}
export async function readStructurePending(bytes:Uint8Array){if(bytes.byteLength>SHOT_STRUCTURE_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureStructurePending(input),{digest,...body}=value.projection,{digest:innerDigest,...inner}=value.projection.rhythm;let outer:string,inside:string;try{outer=await screenplayPreparationHash(body);inside=await screenplayPreparationHash(inner);}catch{throw new ApiError('HASH_FAILED');}if(outer!==digest||inside!==innerDigest)throw new ApiError('INVALID_REQUEST');return value;}
export function exportStructurePending(input:ShotStructurePending){const value=captureStructurePending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`shot-structure-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
export function captureStructureCandidate(input:unknown,entry:ShotStructurePending){try{const value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536));if(value.projectKey!==entry.scope.projectId||!shotStructureCandidateMatches(entry.command,value,entry.projection))throw new Error('complete structure candidate binding');return value;}catch{throw new ApiError('BAD_RESPONSE');}}
