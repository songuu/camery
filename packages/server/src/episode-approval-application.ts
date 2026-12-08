import {EpisodeApprovalSubmissionCommandSchema,EpisodeApprovalServiceReceiptSchema,type EpisodeApprovalServiceReceipt,type EpisodeApprovalSubmissionCommand} from '@camery/ir/episode-approval-record';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureEpisodeApprovalServiceBoundary,type EpisodeApprovalServiceBoundary} from './episode-approval-service.js';

export interface EpisodeApprovalScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeApprovalActor{readonly id:string;readonly role:string}
export interface EpisodeApprovalAuthorizationPort{authorize(scope:EpisodeApprovalScope,command:EpisodeApprovalSubmissionCommand):Promise<EpisodeApprovalActor>}
export interface EpisodeApprovalStorePort{
  read(scope:EpisodeApprovalScope,requestKey:string):Promise<EpisodeApprovalServiceReceipt|null>;
  submit(scope:EpisodeApprovalScope,boundary:EpisodeApprovalServiceBoundary,actor:EpisodeApprovalActor):Promise<EpisodeApprovalServiceReceipt>;
}

/**
 * Explicit application boundary for formal approval writes. Authentication,
 * role checks and persistence are injected ports; there is no permissive
 * default. A repeated request key can only recover the original receipt.
 */
export class EpisodeApprovalApplication{
  constructor(private readonly authorization:EpisodeApprovalAuthorizationPort,private readonly store:EpisodeApprovalStorePort){}
  async submit(input:{scope:EpisodeApprovalScope;command:unknown}):Promise<EpisodeApprovalServiceReceipt>{
    const scope=input.scope,command=EpisodeApprovalSubmissionCommandSchema.parse(input.command),boundary=captureEpisodeApprovalServiceBoundary(command),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','approval actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==boundary.requestDigest)throw new ProjectApplicationError('CONFLICT','approval request key already belongs to another command');return EpisodeApprovalServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,boundary,actor);
    const parsed=EpisodeApprovalServiceReceiptSchema.safeParse(receipt);if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==boundary.requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','approval service receipt binding');
    return parsed.data;
  }
}
