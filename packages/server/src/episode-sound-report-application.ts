import {EpisodeSoundReportSubmissionCommandSchema,EpisodeSoundReportServiceReceiptSchema,type EpisodeSoundReportSubmissionCommand,type EpisodeSoundReportServiceReceipt} from '@camery/ir/episode-sound';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeSoundReportScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeSoundReportActor{readonly id:string;readonly role:string}
export interface EpisodeSoundReportAuthorizationPort{authorize(scope:EpisodeSoundReportScope,command:EpisodeSoundReportSubmissionCommand):Promise<EpisodeSoundReportActor>}
export interface EpisodeSoundReportStorePort{read(scope:EpisodeSoundReportScope,requestKey:string):Promise<EpisodeSoundReportServiceReceipt|null>;submit(scope:EpisodeSoundReportScope,command:EpisodeSoundReportSubmissionCommand,requestDigest:string,actor:EpisodeSoundReportActor):Promise<EpisodeSoundReportServiceReceipt>}

/** Sound declaration boundary only; audio bytes, playback and editor acceptance remain host responsibilities. */
export class EpisodeSoundReportApplication{
  constructor(private readonly authorization:EpisodeSoundReportAuthorizationPort,private readonly store:EpisodeSoundReportStorePort){}
  async submit(input:{scope:EpisodeSoundReportScope;command:unknown}):Promise<EpisodeSoundReportServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeSoundReportSubmissionCommandSchema,input.command,'episode sound report submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode sound report request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode sound report actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode sound report request key already belongs to another command');return EpisodeSoundReportServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeSoundReportServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode sound report receipt binding');
    return parsed.data;
  }
}
