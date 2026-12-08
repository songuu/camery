import {z} from 'zod';
import {GenerationShotDossierSchema,GenerationShotQuerySchema,GENERATION_SHOT_PAGE_BYTES,GENERATION_SHOT_PAGE_SIZE,type GenerationShotDossier,type GenerationShotQuery} from '@camery/ir/generation-shot-dossier';
import type {GenerationScopeSchema} from '@camery/ir/integration-generation';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from '../../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {checkGenerationTaskSnapshot} from './generation-task-data.js';
import {checkGenerationMediaPage} from './media-page-data.js';

export const GENERATION_SHOT_FILE_BYTES=GENERATION_SHOT_PAGE_BYTES+16384;
export async function checkGenerationShotDossier(input:unknown,scope:z.infer<typeof GenerationScopeSchema>,query:GenerationShotQuery):Promise<GenerationShotDossier>{
  try{
    const page=GenerationShotDossierSchema.parse(snapshotJson(input,GENERATION_SHOT_PAGE_BYTES,524288)),{digest,...body}=page,anchor=page.anchor.source;
    if(digest!==await screenplayPreparationHash(body)||!jsonEqual(page.scope,scope)||page.anchor.generationId!==query.anchorGenerationId||page.queryDigest!==await screenplayPreparationHash({scope,target:anchor.target,query})||query.cursor&&page.ceiling!==query.cursor.ceiling||!query.cursor&&page.ceiling!==(page.items[0]?.task.job.generationId??null))throw new Error();
    if(query.cursor){const {digest:cursorDigest,...cursorBody}=query.cursor;if(cursorDigest!==await screenplayPreparationHash(cursorBody)||!jsonEqual(query.cursor.scope,scope)||query.cursor.anchorGenerationId!==query.anchorGenerationId||!jsonEqual(query.cursor.target,anchor.target)||query.cursor.shotId!==anchor.shot.id||query.cursor.after>query.cursor.ceiling)throw new Error();}
    let prior=query.cursor?.after??null;
    for(const item of page.items){
      const task=await checkGenerationTaskSnapshot(item.task),media=await checkGenerationMediaPage(item.media,scope,task.job.generationId),s=item.source,p=task.preparation.command,m=media.manifest;
      if(!jsonEqual(task.scope,scope)||!jsonEqual(s.target,anchor.target)||s.shot.id!==anchor.shot.id||s.draftId!==p.draftId||s.draftRevision!==p.draftRevision||s.linkId!==p.linkId||task.observedAt!==page.observedAt||!page.ceiling||task.job.generationId>page.ceiling||prior&&task.job.generationId>=prior)throw new Error();prior=task.job.generationId;
      if(!jsonEqual(task.cancellation,media.cancellation)||task.archive.manifestDigest!==(m?.digest??null)||task.archive.expected!==(m?.files.length??null)||task.archive.archived!==media.candidates.length||task.archive.matched!==media.candidates.filter(value=>value.specification==='matched').length||task.archive.complete!==media.complete||task.archive.retryAfter!==media.retryAfter||task.archive.errorCode!==media.errorCode)throw new Error();
      if(m&&(!jsonEqual(m.target,s.target)||!jsonEqual(m.shot,s.shot)||m.contextDigest!==s.contextDigest||m.operationId!==task.job.operationId||m.preparationId!==task.job.preparationId||m.requestDigest!==task.job.requestDigest||m.remoteId!==task.progress?.remoteId||m.seed!==p.seed||!jsonEqual(m.mode,{id:p.connection.mode.id,digest:p.connection.mode.digest})||m.connectionDigest!==await screenplayPreparationHash(p.connection)))throw new Error();
      if(task.job.generationId===page.anchor.generationId&&!jsonEqual(s,anchor))throw new Error();
    }
    if(page.next){const {digest:cursorDigest,...cursorBody}=page.next;if(page.items.length!==GENERATION_SHOT_PAGE_SIZE||!jsonEqual(page.next.scope,scope)||page.next.anchorGenerationId!==query.anchorGenerationId||!jsonEqual(page.next.target,anchor.target)||page.next.shotId!==anchor.shot.id||page.next.ceiling!==page.ceiling||page.next.after!==page.items.at(-1)?.task.job.generationId||cursorDigest!==await screenplayPreparationHash(cursorBody))throw new Error();}
    freezeScreenplayPreparation(page);return page;
  }catch{throw new ApiError('BAD_RESPONSE');}
}
const DossierFile=z.strictObject({schema:z.literal('camery.shot-generation-dossier/local-v1'),query:GenerationShotQuerySchema,page:GenerationShotDossierSchema});
export async function readGenerationShotDossier(file:File){if(file.size>GENERATION_SHOT_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>GENERATION_SHOT_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let value:z.infer<typeof DossierFile>;try{value=DossierFile.parse(snapshotJson(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),GENERATION_SHOT_FILE_BYTES,524288));}catch{throw new ApiError('INVALID_REQUEST');}const page=await checkGenerationShotDossier(value.page,value.page.scope,value.query);return {query:value.query,page};}
export function exportGenerationShotDossier(page:GenerationShotDossier,query:GenerationShotQuery){const value=DossierFile.parse(snapshotJson({schema:'camery.shot-generation-dossier/local-v1',query,page},GENERATION_SHOT_FILE_BYTES,524288)),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='shot-dossier-'+page.anchor.source.shot.id+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
