import {EpisodeFilingPackageSubmissionCommandSchema,EpisodeFilingPackageServiceReceiptSchema,type EpisodeFilingPackageSubmissionCommand,type EpisodeFilingPackageServiceReceipt} from '@camery/ir/episode-filing-package';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeFilingPackageScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeFilingPackageActor{readonly id:string;readonly role:string}
export interface EpisodeFilingPackageAuthorizationPort{authorize(scope:EpisodeFilingPackageScope,command:EpisodeFilingPackageSubmissionCommand):Promise<EpisodeFilingPackageActor>}
export interface EpisodeFilingPackageStorePort{read(scope:EpisodeFilingPackageScope,requestKey:string):Promise<EpisodeFilingPackageServiceReceipt|null>;submit(scope:EpisodeFilingPackageScope,command:EpisodeFilingPackageSubmissionCommand,requestDigest:string,actor:EpisodeFilingPackageActor):Promise<EpisodeFilingPackageServiceReceipt>}

/** Filing generation boundary only; PDF/XLSX rendering and filing submission remain host responsibilities. */
export class EpisodeFilingPackageApplication{
  constructor(private readonly authorization:EpisodeFilingPackageAuthorizationPort,private readonly store:EpisodeFilingPackageStorePort){}
  async submit(input:{scope:EpisodeFilingPackageScope;command:unknown}):Promise<EpisodeFilingPackageServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeFilingPackageSubmissionCommandSchema,input.command,'episode filing package submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode filing package request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode filing package actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode filing package request key already belongs to another command');return EpisodeFilingPackageServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeFilingPackageServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode filing package receipt binding');
    return parsed.data;
  }
}
