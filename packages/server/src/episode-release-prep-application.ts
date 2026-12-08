import {EpisodeReleasePrepEvidenceCommandSchema,EpisodeReleasePrepEvidenceReceiptSchema,type EpisodeReleasePrepEvidenceCommand,type EpisodeReleasePrepEvidenceReceipt} from '@camery/ir/episode-release-prep';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeReleasePrepScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeReleasePrepActor{readonly id:string;readonly role:string}
export interface EpisodeReleasePrepAuthorizationPort{authorize(scope:EpisodeReleasePrepScope,command:EpisodeReleasePrepEvidenceCommand):Promise<EpisodeReleasePrepActor>}
export interface EpisodeReleasePrepStorePort{read(scope:EpisodeReleasePrepScope,requestKey:string):Promise<EpisodeReleasePrepEvidenceReceipt|null>;submit(scope:EpisodeReleasePrepScope,command:EpisodeReleasePrepEvidenceCommand,requestDigest:string,actor:EpisodeReleasePrepActor):Promise<EpisodeReleasePrepEvidenceReceipt>}

/** Evidence submission boundary only; actual verification and deployment remain injected host responsibilities. */
export class EpisodeReleasePrepApplication{
  constructor(private readonly authorization:EpisodeReleasePrepAuthorizationPort,private readonly store:EpisodeReleasePrepStorePort){}
  async submit(input:{scope:EpisodeReleasePrepScope;command:unknown}):Promise<EpisodeReleasePrepEvidenceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeReleasePrepEvidenceCommandSchema,input.command,'release preparation evidence submission',2_097_152),requestDigest=projectCommandDigest(command,2_097_152,'release preparation evidence request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','release preparation actor authorization');
    const existing=await this.store.read(scope,command.requestKey);if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','release preparation request key already belongs to another command');return EpisodeReleasePrepEvidenceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeReleasePrepEvidenceReceiptSchema.safeParse(receipt);if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','release preparation evidence receipt binding');return parsed.data;
  }
}
