import {z} from 'zod';
import {ShotMediaDossierSchema,SHOT_MEDIA_DOSSIER_BYTES,type ShotMediaDossier} from '@camery/ir/shot-media-dossier';
import {ShotAssemblyReportSchema,SHOT_ASSEMBLY_REPORT_BYTES,prepareShotAssembly,type ShotAssemblyOptions} from '@camery/ir/shot-assembly';
import {WorkbenchDraftHashSchema} from '@camery/ir/workbench-author-types';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from '../../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {captureShotMediaDossier} from './shot-media-data.js';

export const SHOT_ASSEMBLY_FILE_BYTES=SHOT_MEDIA_DOSSIER_BYTES+SHOT_ASSEMBLY_REPORT_BYTES+8192;
const RecordSchema=z.strictObject({schema:z.literal('camery.shot-assembly/local-v1'),source:ShotMediaDossierSchema,report:ShotAssemblyReportSchema,digest:WorkbenchDraftHashSchema});
export type ShotAssemblyRecord=z.infer<typeof RecordSchema>;
/** Recompute from the full original declaration; a consistent file remains historical, never an execution or adoption capability. */
export async function captureShotAssembly(input:unknown):Promise<ShotAssemblyRecord>{try{const value=RecordSchema.parse(snapshotJson(input,SHOT_ASSEMBLY_FILE_BYTES,524288)),{digest,...body}=value,source=await captureShotMediaDossier(value.source);snapshotJson(value.report,SHOT_ASSEMBLY_REPORT_BYTES,262144);if(digest!==await screenplayPreparationHash(body)||!jsonEqual(value.report,prepareShotAssembly(source,value.report.options)))throw new ApiError('BAD_RESPONSE');freezeScreenplayPreparation(value);return value;}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}}
export async function createShotAssembly(source:ShotMediaDossier,options:ShotAssemblyOptions){try{const original=await captureShotMediaDossier(source),report=prepareShotAssembly(original,options),body={schema:'camery.shot-assembly/local-v1',source:original,report};snapshotJson(report,SHOT_ASSEMBLY_REPORT_BYTES,262144);return await captureShotAssembly({...body,digest:await screenplayPreparationHash(body)});}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}}
export async function readShotAssembly(file:File){if(file.size>SHOT_ASSEMBLY_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>SHOT_ASSEMBLY_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureShotAssembly(value);}
export function exportShotAssembly(value:ShotAssemblyRecord){const record=RecordSchema.parse(snapshotJson(value,SHOT_ASSEMBLY_FILE_BYTES,524288)),url=URL.createObjectURL(new Blob([JSON.stringify(record)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='shot-assembly-'+record.report.shot.id+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
