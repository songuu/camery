import {EpisodeSubtitleReportSubmissionCommandSchema,EpisodeSubtitleReportServiceReceiptSchema,type EpisodeSubtitleReportSubmissionCommand,type EpisodeSubtitleReportServiceReceipt} from '@camery/ir/episode-subtitles';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeSubtitleReportScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeSubtitleReportActor{readonly id:string;readonly role:string}
export interface EpisodeSubtitleReportAuthorizationPort{authorize(scope:EpisodeSubtitleReportScope,command:EpisodeSubtitleReportSubmissionCommand):Promise<EpisodeSubtitleReportActor>}
export interface EpisodeSubtitleReportStorePort{read(scope:EpisodeSubtitleReportScope,requestKey:string):Promise<EpisodeSubtitleReportServiceReceipt|null>;submit(scope:EpisodeSubtitleReportScope,command:EpisodeSubtitleReportSubmissionCommand,requestDigest:string,actor:EpisodeSubtitleReportActor):Promise<EpisodeSubtitleReportServiceReceipt>}

/** Subtitle draft boundary only; timing acceptance and editor import remain host responsibilities. */
export class EpisodeSubtitleReportApplication{
  constructor(private readonly authorization:EpisodeSubtitleReportAuthorizationPort,private readonly store:EpisodeSubtitleReportStorePort){}
  async submit(input:{scope:EpisodeSubtitleReportScope;command:unknown}):Promise<EpisodeSubtitleReportServiceReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeSubtitleReportSubmissionCommandSchema,input.command,'episode subtitle report submission',1_048_576),requestDigest=projectCommandDigest(command,1_048_576,'episode subtitle report request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','episode subtitle report actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','episode subtitle report request key already belongs to another command');return EpisodeSubtitleReportServiceReceiptSchema.parse(existing);}
    const receipt=await this.store.submit(scope,command,requestDigest,actor),parsed=EpisodeSubtitleReportServiceReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','episode subtitle report receipt binding');
    return parsed.data;
  }
}
