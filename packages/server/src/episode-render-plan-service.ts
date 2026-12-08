import {EpisodeRenderPlanSubmissionCommandSchema,EpisodeRenderPlanServiceReceiptSchema,type EpisodeRenderPlanSubmissionCommand,type EpisodeRenderPlanServiceReceipt} from '@camery/ir/episode-render-plan';
import {freeze} from '@camery/methods';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeRenderPlanServiceBoundary{readonly command:Readonly<EpisodeRenderPlanSubmissionCommand>;readonly requestDigest:string;readonly receipt:EpisodeRenderPlanServiceReceipt}

/** Captures a render request without reading media, invoking FFmpeg or publishing output. */
export function captureEpisodeRenderPlanServiceBoundary(input:unknown):EpisodeRenderPlanServiceBoundary{
  const command=captureProjectCommand(EpisodeRenderPlanSubmissionCommandSchema,input,'episode render plan submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode render plan request digest');
  const receipt=EpisodeRenderPlanServiceReceiptSchema.parse({contractVersion:1,operation:'episode_render_plan_submission',requestKey:command.requestKey,requestDigest,sourceDigest:command.sourceDigest,episode:command.episode,rendition:command.rendition,state:'unresolved',authorization:'not_evaluated',serverRevision:null,meaning:'render_plan_service_receipt'});
  return freeze({command,requestDigest,receipt});
}
