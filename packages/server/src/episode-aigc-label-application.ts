import {EpisodeAigcLabelSubmissionCommandSchema,EpisodeAigcLabelServiceReceiptSchema,type EpisodeAigcLabelSubmissionCommand,type EpisodeAigcLabelServiceReceipt} from '@camery/ir/episode-aigc-label';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeAigcLabelScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeAigcLabelActor{readonly id:string;readonly role:string}
export interface EpisodeAigcLabelAuthorizationPort{authorize(scope:EpisodeAigcLabelScope,command:EpisodeAigcLabelSubmissionCommand):Promise<EpisodeAigcLabelActor>}
export interface EpisodeAigcLabelStorePort{read(scope:EpisodeAigcLabelScope,requestKey:string):Promise<EpisodeAigcLabelServiceReceipt|null>;submit(scope:EpisodeAigcLabelScope,command:EpisodeAigcLabelSubmissionCommand,requestDigest:string,actor:EpisodeAigcLabelActor):Promise<EpisodeAigcLabelServiceReceipt>}

/** AIGC verification boundary only; media inspection, legal review and label writes remain host responsibilities. */
export class EpisodeAigcLabelApplication{
  constructor(private readonly authorization:EpisodeAigcLabelAuthorizationPort,private readonly store:EpisodeAigcLabelStorePort){}
  async submit(input:{scope:EpisodeAigcLabelScope;command:unknown}):Promise<EpisodeAigcLabelServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeAigcLabelSubmissionCommandSchema,input.command,'episode AIGC label submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode AIGC label request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode AIGC label actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode AIGC label request key already belongs to another command');return EpisodeAigcLabelServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeAigcLabelServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode AIGC label receipt binding');
    return parsed.data;
  }
}
