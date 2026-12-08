import {z} from 'zod';
import {ShotMediaDossierSchema,SHOT_MEDIA_DOSSIER_BYTES,shotMediaDossierMatches,type ShotMediaDossier} from '@camery/ir/shot-media-dossier';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from '../../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';

export const SHOT_MEDIA_FILE_BYTES=SHOT_MEDIA_DOSSIER_BYTES+1024;
const DossierFile=z.strictObject({schema:z.literal('camery.shot-media-dossier/local-v1'),page:ShotMediaDossierSchema});
export async function captureShotMediaDossier(input:unknown):Promise<ShotMediaDossier>{try{const page=ShotMediaDossierSchema.parse(snapshotJson(input,SHOT_MEDIA_DOSSIER_BYTES,262144)),{digest,...body}=page;if(digest!==await screenplayPreparationHash(body)||!shotMediaDossierMatches(page))throw new Error();freezeScreenplayPreparation(page);return page;}catch{throw new ApiError('BAD_RESPONSE');}}
export async function readShotMediaDossier(file:File){if(file.size>SHOT_MEDIA_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>SHOT_MEDIA_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let value:z.infer<typeof DossierFile>;try{value=DossierFile.parse(snapshotJson(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),SHOT_MEDIA_FILE_BYTES,262144));}catch{throw new ApiError('INVALID_REQUEST');}return captureShotMediaDossier(value.page);}
export function exportShotMediaDossier(page:ShotMediaDossier){const value=DossierFile.parse(snapshotJson({schema:'camery.shot-media-dossier/local-v1',page},SHOT_MEDIA_FILE_BYTES,262144)),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='shot-media-'+page.shot.id+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
