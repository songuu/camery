import {EpisodeDeliverySubmissionCommandSchema,EpisodeDeliveryServiceReceiptSchema,type EpisodeDeliverySubmissionCommand,type EpisodeDeliveryServiceReceipt} from '@camery/ir/episode-delivery';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeDeliveryScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeDeliveryActor{readonly id:string;readonly role:string}
export interface EpisodeDeliveryAuthorizationPort{authorize(scope:EpisodeDeliveryScope,command:EpisodeDeliverySubmissionCommand):Promise<EpisodeDeliveryActor>}
export interface EpisodeDeliveryStorePort{read(scope:EpisodeDeliveryScope,requestKey:string):Promise<EpisodeDeliveryServiceReceipt|null>;submit(scope:EpisodeDeliveryScope,command:EpisodeDeliverySubmissionCommand,requestDigest:string,actor:EpisodeDeliveryActor):Promise<EpisodeDeliveryServiceReceipt>}

/** Delivery declaration boundary only; interchange export and editor import remain host responsibilities. */
export class EpisodeDeliveryApplication{
  constructor(private readonly authorization:EpisodeDeliveryAuthorizationPort,private readonly store:EpisodeDeliveryStorePort){}
  async submit(input:{scope:EpisodeDeliveryScope;command:unknown}):Promise<EpisodeDeliveryServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeDeliverySubmissionCommandSchema,input.command,'episode delivery submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode delivery request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode delivery actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode delivery request key already belongs to another command');return EpisodeDeliveryServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeDeliveryServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode delivery receipt binding');
    return parsed.data;
  }
}
