import {EpisodeRightsLedgerSubmissionCommandSchema,EpisodeRightsLedgerServiceReceiptSchema,type EpisodeRightsLedgerSubmissionCommand,type EpisodeRightsLedgerServiceReceipt} from '@camery/ir/episode-rights-ledger';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeRightsLedgerScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeRightsLedgerActor{readonly id:string;readonly role:string}
export interface EpisodeRightsLedgerAuthorizationPort{authorize(scope:EpisodeRightsLedgerScope,command:EpisodeRightsLedgerSubmissionCommand):Promise<EpisodeRightsLedgerActor>}
export interface EpisodeRightsLedgerStorePort{read(scope:EpisodeRightsLedgerScope,requestKey:string):Promise<EpisodeRightsLedgerServiceReceipt|null>;submit(scope:EpisodeRightsLedgerScope,command:EpisodeRightsLedgerSubmissionCommand,requestDigest:string,actor:EpisodeRightsLedgerActor):Promise<EpisodeRightsLedgerServiceReceipt>}

/** Rights review boundary only; legal decisions and consent writes remain injected host responsibilities. */
export class EpisodeRightsLedgerApplication{
  constructor(private readonly authorization:EpisodeRightsLedgerAuthorizationPort,private readonly store:EpisodeRightsLedgerStorePort){}
  async submit(input:{scope:EpisodeRightsLedgerScope;command:unknown}):Promise<EpisodeRightsLedgerServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeRightsLedgerSubmissionCommandSchema,input.command,'episode rights ledger submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode rights ledger request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode rights ledger actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode rights ledger request key already belongs to another command');return EpisodeRightsLedgerServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeRightsLedgerServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode rights ledger receipt binding');
    return parsed.data;
  }
}
