import {EpisodeRenderPlanSubmissionCommandSchema,EpisodeRenderPlanServiceReceiptSchema,type EpisodeRenderPlanSubmissionCommand,type EpisodeRenderPlanServiceReceipt} from '@camery/ir/episode-render-plan';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeRenderPlanScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeRenderPlanActor{readonly id:string;readonly role:string}
export interface EpisodeRenderPlanAuthorizationPort{authorize(scope:EpisodeRenderPlanScope,command:EpisodeRenderPlanSubmissionCommand):Promise<EpisodeRenderPlanActor>}
export interface EpisodeRenderPlanStorePort{read(scope:EpisodeRenderPlanScope,requestKey:string):Promise<EpisodeRenderPlanServiceReceipt|null>;submit(scope:EpisodeRenderPlanScope,command:EpisodeRenderPlanSubmissionCommand,requestDigest:string,actor:EpisodeRenderPlanActor):Promise<EpisodeRenderPlanServiceReceipt>}

/** Render-plan boundary only; FFmpeg and media observation remain injected host responsibilities. */
export class EpisodeRenderPlanApplication{
  constructor(private readonly authorization:EpisodeRenderPlanAuthorizationPort,private readonly store:EpisodeRenderPlanStorePort){}
  async submit(input:{scope:EpisodeRenderPlanScope;command:unknown}):Promise<EpisodeRenderPlanServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeRenderPlanSubmissionCommandSchema,input.command,'episode render plan submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode render plan request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode render plan actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode render plan request key already belongs to another command');return EpisodeRenderPlanServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeRenderPlanServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode render plan receipt binding');
    return parsed.data;
  }
}
