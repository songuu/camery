import {EpisodeReleaseTrialDeploymentCommandSchema,EpisodeReleaseTrialDeploymentReceiptSchema,type EpisodeReleaseTrialDeploymentCommand,type EpisodeReleaseTrialDeploymentReceipt} from '@camery/ir/episode-release-trial';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeReleaseTrialScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeReleaseTrialActor{readonly id:string;readonly role:string}
export interface EpisodeReleaseTrialAuthorizationPort{authorize(scope:EpisodeReleaseTrialScope,command:EpisodeReleaseTrialDeploymentCommand):Promise<EpisodeReleaseTrialActor>}
export interface EpisodeReleaseTrialStorePort{read(scope:EpisodeReleaseTrialScope,requestKey:string):Promise<EpisodeReleaseTrialDeploymentReceipt|null>;submit(scope:EpisodeReleaseTrialScope,command:EpisodeReleaseTrialDeploymentCommand,requestDigest:string,actor:EpisodeReleaseTrialActor):Promise<EpisodeReleaseTrialDeploymentReceipt>}

/** Trial deployment boundary only; host code must provide authorization, persistence and deployment. */
export class EpisodeReleaseTrialApplication{
  constructor(private readonly authorization:EpisodeReleaseTrialAuthorizationPort,private readonly store:EpisodeReleaseTrialStorePort){}
  async submit(input:{scope:EpisodeReleaseTrialScope;command:unknown}):Promise<EpisodeReleaseTrialDeploymentReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeReleaseTrialDeploymentCommandSchema,input.command,'episode release trial deployment submission',524288),requestDigest=projectCommandDigest(command,524288,'episode release trial deployment request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode release trial actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode release trial request key already belongs to another command');return EpisodeReleaseTrialDeploymentReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeReleaseTrialDeploymentReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode release trial receipt binding');
    return parsed.data;
  }
}
