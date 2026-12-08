import {EpisodeDemoSandboxResetCommandSchema,EpisodeDemoSandboxResetReceiptSchema,type EpisodeDemoSandboxResetCommand,type EpisodeDemoSandboxResetReceipt} from '@camery/ir/episode-demo-sandbox-reset';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export interface EpisodeDemoSandboxScope{readonly tenantId:string;readonly projectId:string;readonly authorId:string}
export interface EpisodeDemoSandboxActor{readonly id:string;readonly role:string}
export interface EpisodeDemoSandboxAuthorizationPort{authorize(scope:EpisodeDemoSandboxScope,command:EpisodeDemoSandboxResetCommand):Promise<EpisodeDemoSandboxActor>}
export interface EpisodeDemoSandboxStorePort{
  read(scope:EpisodeDemoSandboxScope,requestKey:string):Promise<EpisodeDemoSandboxResetReceipt|null>;
  reset(scope:EpisodeDemoSandboxScope,command:EpisodeDemoSandboxResetCommand,requestDigest:string,actor:EpisodeDemoSandboxActor):Promise<EpisodeDemoSandboxResetReceipt>;
}

/** Explicit reset boundary; this class never creates an instance or opens an external connection itself. */
export class EpisodeDemoSandboxResetApplication{
  constructor(private readonly authorization:EpisodeDemoSandboxAuthorizationPort,private readonly store:EpisodeDemoSandboxStorePort){}
  async reset(input:{scope:EpisodeDemoSandboxScope;command:unknown}):Promise<EpisodeDemoSandboxResetReceipt>{
    const scope=input.scope,command=captureProjectCommand(EpisodeDemoSandboxResetCommandSchema,input.command,'demo sandbox reset submission',262144),requestDigest=projectCommandDigest(command,262144,'demo sandbox reset request digest'),actor=await this.authorization.authorize(scope,command);
    if(!actor.id||!actor.role)throw new ProjectApplicationError('CONFLICT','demo sandbox reset actor authorization');
    const existing=await this.store.read(scope,command.requestKey);
    if(existing){if(existing.requestKey!==command.requestKey||existing.requestDigest!==requestDigest)throw new ProjectApplicationError('CONFLICT','demo sandbox reset request key already belongs to another command');return EpisodeDemoSandboxResetReceiptSchema.parse(existing);}
    const receipt=await this.store.reset(scope,command,requestDigest,actor),parsed=EpisodeDemoSandboxResetReceiptSchema.safeParse(receipt);
    if(!parsed.success||parsed.data.requestKey!==command.requestKey||parsed.data.requestDigest!==requestDigest||parsed.data.sourceDigest!==command.sourceDigest)throw new ProjectApplicationError('STORAGE_FAILED','demo sandbox reset receipt binding');
    return parsed.data;
  }
}
