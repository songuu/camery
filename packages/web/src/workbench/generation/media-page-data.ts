import {GenerationMediaPageSchema,generationArchiveMatchesManifest,GENERATION_MEDIA_PAGE_BYTES,type GenerationSelection} from '@camery/ir/generation-media';
import type {GenerationScopeSchema} from '@camery/ir/integration-generation';
import type {z} from 'zod';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from '../../api.js';
import {screenplayPreparationHash} from '../../screenplay-prepare-pending.js';
import {checkGenerationCancellationView} from '../tasks/cancellation-data.js';

async function record(value:{digest:string}){const {digest,...body}=value;if(digest!==await screenplayPreparationHash(body))throw new ApiError('BAD_RESPONSE');}
async function selection(value:GenerationSelection,scope:z.infer<typeof GenerationScopeSchema>){if(!jsonEqual(value.scope,scope)||value.commandDigest!==await screenplayPreparationHash({scope,command:value.command}))throw new ApiError('BAD_RESPONSE');await record(value);}
/** Shared by online candidate reads and offline dossier records; it never reads media bytes or makes a choice. */
export async function checkGenerationMediaPage(input:unknown,scope:z.infer<typeof GenerationScopeSchema>,generationId:string){
  try{
    const value=GenerationMediaPageSchema.parse(snapshotJson(input,GENERATION_MEDIA_PAGE_BYTES,131072));
    if(!jsonEqual(value.scope,scope)||value.generationId!==generationId)throw new ApiError('BAD_RESPONSE');
    if(value.cancellation)await checkGenerationCancellationView(value.cancellation,scope,generationId);
    if(value.reviews&&(new Set(value.reviews.map(item=>item.candidateId)).size!==value.reviews.length||value.reviews.some(item=>item.generationId!==generationId||!value.candidates.some(candidate=>candidate.candidateId===item.candidateId&&candidate.digest===item.archiveDigest)||new Set(item.reasons).size!==item.reasons.length||item.decision==='accepted'&&(item.reasons.length!==0||item.issueCount!==0||item.nextAction!=='none')||item.decision!=='accepted'&&!item.reasons.length||item.decision==='needs_patch'&&item.nextAction!=='repair_image'||item.decision==='retake'&&!['revise_prompt','replace_reference','new_generation'].includes(item.nextAction)||item.decision==='rejected'&&item.nextAction!=='none')))throw new ApiError('BAD_RESPONSE');
    const manifest=value.manifest;if(manifest&&value.cancellation?.record&&(value.cancellation.record.command.operationId!==manifest.operationId||value.cancellation.record.command.requestDigest!==manifest.requestDigest))throw new ApiError('BAD_RESPONSE');
    if(!manifest){if(value.candidates.length||value.complete||value.selection)throw new ApiError('BAD_RESPONSE');return value;}
    if(!jsonEqual(manifest.scope,scope)||manifest.generationId!==generationId)throw new ApiError('BAD_RESPONSE');await record(manifest);
    if(new Set(value.candidates.map(row=>row.candidateId)).size!==value.candidates.length||value.candidates.some((row,index)=>!generationArchiveMatchesManifest(row,manifest)||index>0&&row.index<=value.candidates[index-1]!.index)||value.complete&&(value.candidates.length!==manifest.files.length||value.candidates.some((row,index)=>row.index!==index)))throw new ApiError('BAD_RESPONSE');
    for(const row of value.candidates)await record(row);
    if(value.selection){await selection(value.selection,scope);if(value.selection.contextDigest!==manifest.contextDigest||!jsonEqual(value.selection.target,manifest.target)||!jsonEqual(value.selection.shot,manifest.shot))throw new ApiError('BAD_RESPONSE');}
    return value;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
