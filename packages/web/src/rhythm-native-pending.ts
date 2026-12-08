import {z} from 'zod';
import {RhythmReportSchema,rhythmReportMatches,RHYTHM_REPORT_BYTES,RHYTHM_SOURCE_BYTES} from '@camery/ir/rhythm-strip';
import {RhythmPlanSchema} from '@camery/ir/rhythm-plan';
import {RhythmNativePrepareCommandSchema,rhythmQueryFromCommand,rhythmPlanForReport} from '@camery/ir/rhythm-native-prepare';
import {rhythmCandidateMatches} from '@camery/ir/rhythm-native-match';
import {WorkbenchCandidateDetailSchema} from '@camery/ir/workbench';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const RHYTHM_PENDING_BYTES=6291456;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Pending=z.strictObject({schema:z.literal('camery.rhythm-native-pending/local-v1'),scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),actorId:RhythmPlanSchema.shape.id,report:RhythmReportSchema,original:RhythmPlanSchema.nullable(),command:RhythmNativePrepareCommandSchema})
  .refine(value=>{const c=value.command,plans=value.report.source.plans;if(plans===undefined||value.scope.projectId!==value.report.source.projectKey||c.reportDigest!==value.report.digest||!rhythmReportMatches(rhythmQueryFromCommand(c),value.report))return false;return c.edit.kind==='create'?value.original===null&&plans.length===0:!!value.original&&value.original.id===c.edit.id&&value.original.version===c.edit.expectedVersion&&c.edit.expectedVersion<Number.MAX_SAFE_INTEGER&&plans.length===1&&jsonEqual(value.original,plans[0]);});
export type RhythmNativePending=z.infer<typeof Pending>;
export function captureRhythmPending(input:unknown):RhythmNativePending{try{const value=Pending.parse(snapshotJson(input,RHYTHM_PENDING_BYTES,65536));snapshotJson(value.report,RHYTHM_REPORT_BYTES,65536);snapshotJson(value.report.source,RHYTHM_SOURCE_BYTES,65536);rhythmPlanForReport(value.report,value.command);freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function readRhythmPending(bytes:Uint8Array){if(bytes.byteLength>RHYTHM_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureRhythmPending(input),{digest,...body}=value.report;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');return value;}
export function exportRhythmPending(input:RhythmNativePending){const value=captureRhythmPending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`rhythm-native-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
export function captureRhythmCandidate(input:unknown,entry:RhythmNativePending){try{const value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536));if(value.projectKey!==entry.scope.projectId||!rhythmCandidateMatches(entry.command,value))throw new Error('candidate binding');const difference=value.differences[0];if(difference&&(!jsonEqual(difference.after,rhythmPlanForReport(entry.report,entry.command,entry.command.edit.kind==='create'?1:entry.command.edit.expectedVersion+1))||!jsonEqual(difference.before,entry.original)))throw new Error('complete original plan binding');return value;}catch{throw new ApiError('BAD_RESPONSE');}}
