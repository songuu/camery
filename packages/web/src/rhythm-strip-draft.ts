import {z} from 'zod';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {RevisionRef} from '@camery/ir';
import {RhythmReportSchema,rhythmReportMatches,rhythmMarkerPosition,RHYTHM_REPORT_BYTES,RHYTHM_SOURCE_BYTES,type RhythmReport} from '@camery/ir/rhythm-strip';
import {WorkbenchSnapshotSchema,WorkbenchStateSchema,type WorkbenchState} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const RHYTHM_DRAFT_BYTES=6291456;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Raw=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const Episode=StoryboardPackageV09.shape.episodes.element,Rendition=StoryboardPackageV09.shape.renditions.element;
export const RhythmLocalMarkerSchema=z.strictObject({id:Key,shot:RevisionRef,offset:Raw(256),text:Raw(1000)});
export type RhythmLocalMarker=z.infer<typeof RhythmLocalMarkerSchema>;
const Body=z.strictObject({scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),head:WorkbenchStateSchema,episodes:z.array(Episode).max(2000),renditions:z.array(Rendition).max(128),pages:z.partialRecord(z.enum(['episodes','renditions']),z.strictObject({total:z.int().nonnegative(),nextCursor:z.string().max(4096).nullable()})),episodePin:Raw(256),renditionPin:Raw(256),timing:z.enum(['planned','measured_if_available']),report:RhythmReportSchema.nullable(),markers:z.array(RhythmLocalMarkerSchema).max(128)})
  .refine(value=>value.scope.projectId===value.head.projectKey&&value.head.schemaVersion==='0.9.0-draft'&&new Set(value.episodes.map(row=>row.id)).size===value.episodes.length&&new Set(value.renditions.map(row=>row.id)).size===value.renditions.length&&new Set(value.markers.map(row=>row.id)).size===value.markers.length&&(!value.report?value.markers.length===0:value.report.source.projectKey===value.scope.projectId&&value.report.source.projectId===value.head.projectId&&value.report.source.snapshotRevision===value.head.snapshotRevision&&value.report.source.writeVersion===value.head.writeVersion&&rhythmReportMatches(value.report.query,value.report)&&value.markers.every(row=>value.report!.spans.some(span=>sourcePin(span.shot)===sourcePin(row.shot)))),{message:'One fixed original rhythm scope and exact local marker source'});
export type RhythmDraft=z.infer<typeof Body>;
const File=z.strictObject({schema:z.literal('camery.rhythm-draft/local-v1'),draft:Body});
export const sourcePin=(row:{id:string;version:number})=>row.id+'/'+row.version;
export function captureRhythmDraft(input:unknown):RhythmDraft{try{const draft=Body.parse(snapshotJson(input,RHYTHM_DRAFT_BYTES,65536));snapshotJson({episodes:draft.episodes,renditions:draft.renditions},1048576,65536);if(draft.report){snapshotJson(draft.report,RHYTHM_REPORT_BYTES,65536);snapshotJson(draft.report.source,RHYTHM_SOURCE_BYTES,65536);}freezeScreenplayPreparation(draft);return draft;}catch{throw new ApiError('INVALID_REQUEST');}}
export function captureRhythmPage(input:unknown,head:WorkbenchState,collection:'episodes'|'renditions'){
  try{const page=WorkbenchSnapshotSchema.parse(snapshotJson(input,1048576,65536));if(page.projectKey!==head.projectKey||page.projectId!==head.projectId||page.schemaVersion!==head.schemaVersion||page.snapshotRevision!==head.snapshotRevision||page.writeVersion!==head.writeVersion||page.scope.kind!=='project'||page.scope.id!==head.projectId||page.renditionId!==null||page.counts.some(row=>row.collection!==collection)||page.rows.some(row=>row.role!=='owned'||row.ref.collection!==collection))throw new ApiError('BAD_RESPONSE');
    const total=page.counts.find(row=>row.collection===collection)?.count??0;if(total<page.rows.length||new Set(page.rows.map(row=>row.ref.id)).size!==page.rows.length)throw new ApiError('BAD_RESPONSE');
    return {episodes:collection==='episodes'?page.rows.map(row=>Episode.parse(row.value)):[],renditions:collection==='renditions'?page.rows.map(row=>Rendition.parse(row.value)):[],total,nextCursor:page.nextCursor};
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
export function mergeRhythmRows<T extends {id:string}>(original:T[],added:T[]):T[]{const rows=new Map(original.map(row=>[row.id,row]));for(const row of added){const old=rows.get(row.id);if(old&&!jsonEqual(old,row))throw new ApiError('CONFLICT');rows.set(row.id,row);}return [...rows.values()];}
export function parseRhythmMarkerOffset(text:string){if(!/^\d+(?:\.\d+)?(?:[eE][+-]?\d{1,3})?$/.test(text))return null;const value=Number(text);return !Number.isFinite(value)||value<0||value===0&&/[1-9]/.test(text.split(/[eE]/)[0]!)?null:value;}
export function localRhythmPosition(report:RhythmReport,marker:RhythmLocalMarker){const offset=parseRhythmMarkerOffset(marker.offset);if(!marker.text.trim()||offset===null)return null;try{return rhythmMarkerPosition(report,marker.shot,offset);}catch{return null;}}
export async function readRhythmDraft(bytes:Uint8Array){if(bytes.byteLength>RHYTHM_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let draft:RhythmDraft;try{const input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));draft=captureRhythmDraft(File.parse(snapshotJson(input,RHYTHM_DRAFT_BYTES,65536)).draft);}catch{throw new ApiError('INVALID_REQUEST');}if(draft.report){const {digest,...body}=draft.report;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');}return draft;}
export function exportRhythmDraft(input:RhythmDraft){const draft=captureRhythmDraft(input);let file:unknown;try{file=snapshotJson({schema:'camery.rhythm-draft/local-v1',draft},RHYTHM_DRAFT_BYTES,65536);}catch{throw new ApiError('INPUT_LIMIT');}const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download='rhythm-strip-draft.json';link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
