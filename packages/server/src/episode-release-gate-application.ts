import {EpisodeReleaseGateSubmissionCommandSchema,EpisodeReleaseGateServiceReceiptSchema,type EpisodeReleaseGateSubmissionCommand,type EpisodeReleaseGateServiceReceipt} from '@camery/ir/episode-release-gate';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeReleaseGateScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeReleaseGateActor{readonly id:string;readonly role:string}
export interface EpisodeReleaseGateAuthorizationPort{authorize(scope:EpisodeReleaseGateScope,command:EpisodeReleaseGateSubmissionCommand):Promise<EpisodeReleaseGateActor>}
export interface EpisodeReleaseGateStorePort{read(scope:EpisodeReleaseGateScope,requestKey:string):Promise<EpisodeReleaseGateServiceReceipt|null>;submit(scope:EpisodeReleaseGateScope,command:EpisodeReleaseGateSubmissionCommand,requestDigest:string,actor:EpisodeReleaseGateActor):Promise<EpisodeReleaseGateServiceReceipt>}

/** Release gate boundary only; approval and publish remain injected host responsibilities. */
export class EpisodeReleaseGateApplication{
  constructor(private readonly authorization:EpisodeReleaseGateAuthorizationPort,private readonly store:EpisodeReleaseGateStorePort){}
  async submit(input:{scope:EpisodeReleaseGateScope;command:unknown}):Promise<EpisodeReleaseGateServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeReleaseGateSubmissionCommandSchema,input.command,'episode release gate submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode release gate request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode release gate actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode release gate request key already belongs to another command');return EpisodeReleaseGateServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeReleaseGateServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode release gate receipt binding');
    return parsed.data;
  }
}
