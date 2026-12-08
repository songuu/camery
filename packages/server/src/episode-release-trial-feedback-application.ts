import {EpisodeReleaseTrialFeedbackCommandSchema,EpisodeReleaseTrialFeedbackServiceReceiptSchema,type EpisodeReleaseTrialFeedbackCommand,type EpisodeReleaseTrialFeedbackServiceReceipt} from '@camery/ir/episode-release-trial-feedback';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {projectCommandDigest,captureProjectCommand} from './projects/project-command-data.js';

export interface EpisodeTrialFeedbackScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeTrialFeedbackActor{readonly id:string;readonly role:string}
export interface EpisodeTrialFeedbackAuthorizationPort{authorize(scope:EpisodeTrialFeedbackScope,command:EpisodeReleaseTrialFeedbackCommand):Promise<EpisodeTrialFeedbackActor>}
export interface EpisodeTrialFeedbackStorePort{
  read(scope:EpisodeTrialFeedbackScope,requestKey:string):Promise<EpisodeReleaseTrialFeedbackServiceReceipt|null>;
  submit(scope:EpisodeTrialFeedbackScope,command:EpisodeReleaseTrialFeedbackCommand,requestDigest:string,actor:EpisodeTrialFeedbackActor):Promise<EpisodeReleaseTrialFeedbackServiceReceipt>;
}

/** Explicit service boundary; no default authorization, persistence or delivery implementation is provided. */
export class EpisodeReleaseTrialFeedbackApplication{
  constructor(private readonly authorization:EpisodeTrialFeedbackAuthorizationPort,private readonly store:EpisodeTrialFeedbackStorePort){}
  async submit(input:{scope:EpisodeTrialFeedbackScope;command:unknown}):Promise<EpisodeReleaseTrialFeedbackServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeReleaseTrialFeedbackCommandSchema,input.command,'episode trial feedback submission',524288),requestDigest=projectCommandDigest(command,524288,'episode trial feedback request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode trial feedback actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode trial feedback request key already belongs to another command');return EpisodeReleaseTrialFeedbackServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeReleaseTrialFeedbackServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode trial feedback receipt binding');
    return parsed.data;
  }
}
