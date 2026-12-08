import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {AccessError,authorize,parseIdentity,permissionsFor,accessId} from '@camery/access';
import {z} from 'zod';
import {VersioningError} from '@camery/versioning';
import {VersionPersistenceError} from '@camery/versioning/node';
import {OutlineError} from '@camery/script/outline/contracts';
import {ScreenplayError} from '@camery/script/screenplay';
import {WorkbenchCandidateDetailSchema,WorkbenchPreviewResultSchema} from '@camery/ir/workbench';
import {CandidateReceiptSchema,CandidateReceiptPageSchema} from '@camery/ir/candidate-receipts';
import {SharedCandidateDecisionSchema,SharedCandidateReceiptAddressSchema,SharedCandidateHandoffQuerySchema,SharedCandidateHandoffSchema} from '@camery/ir/shared-candidate-decisions';
import {SharedCandidateCatalogQuerySchema,SharedCandidateCatalogPageSchema,SharedCandidateDetailSchema,SharedCandidateEvidencePageSchema,SharedCandidateCompareQuerySchema,SharedCandidateComparePageSchema,SharedCandidateValueQuerySchema,SharedCandidateValuePageSchema,SHARED_CANDIDATE_ENVELOPE_BYTES} from '@camery/ir/shared-candidates';
import {SharedCandidateCapabilitiesSchema,SharedCandidateReadAddressSchema,SharedCandidateEvidenceAddressSchema,SharedCandidateSelectionAddressSchema} from '@camery/ir/shared-candidate-http';
import {snapshotJson} from '@camery/methods/json';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {SharedCandidateApplication} from './shared-candidate-application.js';
import type {SharedCandidateOptions} from './shared-candidate-options.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {ProjectIdentityError} from './contracts.js';
import {captureProjectCommand} from './project-command-data.js';

export interface SharedCandidateHttpOptions extends SharedCandidateOptions{readonly preparationsEnabled:boolean;readonly decisionsEnabled?:boolean;readonly screenplayFinalizationEnabled?:boolean}
const HOST=Symbol('camery.shared-candidates.http');
class SharedCandidateHttpHost{
  readonly application:SharedCandidateApplication|null;
  constructor(readonly tenantId:string,readonly options?:SharedCandidateHttpOptions){
    if(options&&options.tenantId!==tenantId)throw new Error('Shared candidate tenant mismatch');
    this.application=options?new SharedCandidateApplication(options):null;
  }
  app(){if(!this.application)throw new ProjectApplicationError('STORAGE_FAILED','shared candidates not configured');return this.application;}
  capabilities(subject:unknown,projectId:string){
    const identity=parseIdentity(subject);authorize(identity,this.tenantId,projectId,'project:read');
    const enabled=!!this.application,canPrepareSelection=enabled&&!!this.options?.preparationsEnabled&&permissionsFor(identity,this.tenantId,projectId).includes('candidate:write');
    const canDecide=enabled&&!!this.options?.decisionsEnabled&&permissionsFor(identity,this.tenantId,projectId).includes('candidate:review');
    return {contractVersion:2 as const,projectKey:projectId,enabled,canPrepareSelection,sourceKinds:enabled?['manual','development',...(this.options?.outline?['outline']:[]),...(this.options?.screenplay?['screenplay']:[]),'unmanaged']:[],reason:!enabled?'not_configured':!this.options?.preparationsEnabled?'preparations_disabled':!canPrepareSelection?'role_read_only':null,canDecide,decisionsReason:!enabled?'not_configured':!this.options?.decisionsEnabled?'decisions_disabled':!canDecide?'role_read_only':null};
  }
  prepare(subject:unknown,projectId:string){authorize(subject,this.tenantId,projectId,'candidate:write');if(!this.options?.preparationsEnabled)throw new ProjectApplicationError('STORAGE_FAILED','shared selection preparations disabled');return this.app();}
  decide(subject:unknown,projectId:string){authorize(subject,this.tenantId,projectId,'candidate:review');if(!this.options?.decisionsEnabled)throw new ProjectApplicationError('STORAGE_FAILED','shared candidate decisions disabled');return this.app();}
}
function command<S extends z.ZodType>(schema:S,input:unknown){return captureProjectCommand(schema,input,'shared candidate HTTP command',32768);}
function idempotency(request:AuthRequest,commandId:string){
  const count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];
  if(count!==1||typeof key!=='string'||!accessId.safeParse(key).success||key!==commandId)throw new ProjectApplicationError('INVALID_INPUT','shared candidate idempotency key');
}
async function envelope<S extends z.ZodType>(schema:S,request:AuthRequest,read:()=>unknown):Promise<{data:z.infer<S>;requestId:string}>{
  try{
    const value=await read();let data:z.infer<S>;
    try{data=schema.parse(snapshotJson(value,SHARED_CANDIDATE_ENVELOPE_BYTES,131072));snapshotJson({data,requestId:request.id},SHARED_CANDIDATE_ENVELOPE_BYTES,131072);}
    catch{throw new ProjectApplicationError('STORAGE_FAILED','shared candidate HTTP response');}
    return {data,requestId:request.id};
  }catch(error){
    if(error instanceof AccessError||error instanceof ProjectApplicationError||error instanceof ProjectIdentityError||error instanceof VersionPersistenceError)throw error;
    if(error instanceof VersioningError)throw new ProjectApplicationError(error.code==='INPUT_LIMIT'?'INPUT_LIMIT':'CONFLICT','shared candidate comparison');
    if(error instanceof OutlineError||error instanceof ScreenplayError){const code=error.code;throw new ProjectApplicationError(code==='INVALID_INPUT'?'INVALID_INPUT':code==='INPUT_LIMIT'?'INPUT_LIMIT':code==='NOT_FOUND'?'NOT_FOUND':code==='CONFLICT'?'CONFLICT':'STORAGE_FAILED','shared candidate source');}
    throw new ProjectApplicationError('STORAGE_FAILED','shared candidate HTTP operation');
  }
}
@Controller('api/v1/projects/:projectId/shared-candidates')
class SharedCandidateController{
  constructor(@Inject(HOST) private readonly host:SharedCandidateHttpHost){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return envelope(SharedCandidateCapabilitiesSchema,request,()=>this.host.capabilities(request.principal,projectId));}
  @Post('catalog') @RequireAccess('project:read')
  catalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(SharedCandidateCatalogPageSchema,request,()=>this.host.app().list({subject:request.principal,projectId,command:command(SharedCandidateCatalogQuerySchema,body)}));}
  @Post('candidate') @RequireAccess('project:read')
  candidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(SharedCandidateDetailSchema,request,()=>{const {candidateId,sourceKind,...query}=command(SharedCandidateReadAddressSchema,body);return this.host.app().candidate({subject:request.principal,projectId,candidateId,sourceKind,command:query});});}
  @Post('evidence') @RequireAccess('project:read')
  evidence(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(SharedCandidateEvidencePageSchema,request,()=>{const {candidateId,sourceKind,...query}=command(SharedCandidateEvidenceAddressSchema,body);return this.host.app().evidence({subject:request.principal,projectId,candidateId,sourceKind,command:query});});}
  @Post('compare') @RequireAccess('project:read')
  compare(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(SharedCandidateComparePageSchema,request,()=>this.host.app().compare({subject:request.principal,projectId,command:command(SharedCandidateCompareQuerySchema,body)}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(SharedCandidateValuePageSchema,request,()=>this.host.app().value({subject:request.principal,projectId,command:command(SharedCandidateValueQuerySchema,body)}));}
  @Post('selection-preview') @RequireAccess('candidate:write')
  preview(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(WorkbenchPreviewResultSchema,request,()=>{const input=command(SharedCandidateSelectionAddressSchema,body);return this.host.prepare(request.principal,projectId).previewSelection({subject:request.principal,projectId,...input});});}
  @Post('selections') @RequireAccess('candidate:write')
  selection(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(WorkbenchCandidateDetailSchema,request,()=>{const input=command(SharedCandidateSelectionAddressSchema,body);idempotency(request,input.command.applicationId);return this.host.prepare(request.principal,projectId).prepareSelection({subject:request.principal,projectId,...input});});}
  @Post('decisions') @RequireAccess('candidate:review')
  decision(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(CandidateReceiptSchema,request,()=>{
    const {action,...input}=command(SharedCandidateDecisionSchema,body);idempotency(request,input.requestId);const app=this.host.decide(request.principal,projectId),context={subject:request.principal,projectId,...input};
    return action==='adopt'?app.adoptCandidate(context):app.rejectCandidate(context);
  });}
  @Post('receipt-messages') @RequireAccess('project:read')
  receipt(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(CandidateReceiptPageSchema,request,()=>this.host.app().receiptMessages({subject:request.principal,projectId,...command(SharedCandidateReceiptAddressSchema,body)}));}
  @Post('handoff') @RequireAccess('project:read')
  handoff(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){return envelope(SharedCandidateHandoffSchema,request,()=>{
    const {candidateId,sourceKind,...query}=command(SharedCandidateHandoffQuerySchema,body);return this.host.app().handoff({subject:request.principal,projectId,candidateId,sourceKind,command:query});
  });}
}
@Module({})
export class SharedCandidateModule{
  static register(tenantId:string,options?:SharedCandidateHttpOptions):DynamicModule{return {module:SharedCandidateModule,controllers:[SharedCandidateController],providers:[{provide:HOST,useValue:new SharedCandidateHttpHost(tenantId,options)}]};}
}
