import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {AccessError,authorize,parseIdentity,permissionsFor,accessId} from '@camery/access';
import {z} from 'zod';
import {ContinuityError} from '@camery/script/continuity';
import {VersionPersistenceError} from '@camery/versioning/node';
import {CandidateReceiptPageSchema} from '@camery/ir/candidate-receipts';
import {LedgerNativeCapabilitiesSchema,LedgerNativePrepareCommandSchema,LedgerNativeDecisionCommandSchema,LedgerNativeCandidateQuerySchema,LedgerNativeCandidateSchema,LedgerNativeReceiptQuerySchema,LedgerNativeDecisionReceiptSchema,LedgerNativeProofSchema,LedgerNativeProofValueQuerySchema,LedgerNativeProofValuePageSchema,LedgerNativeCandidateValueQuerySchema,LedgerNativeCandidateValuePageSchema} from '@camery/ir/screenplay-ledger-adoption';
import type {LedgerNativeCandidate} from '@camery/ir/screenplay-ledger-adoption';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {ProjectIdentityError} from './contracts.js';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from './read-cursor.js';
import {continuityValueBytes} from './continuity-value-bytes.js';
import type {ContinuityAdoptionOptions} from './continuity-adoption-options.js';
import {ContinuityAdoptionApplication} from './continuity-adoption-application.js';
import {ContinuityNextQuerySchema,ContinuityNextHeaderSchema,ContinuityNextValueQuerySchema,ContinuityNextValuePageSchema} from '@camery/ir/continuity-next-episode';

export interface ContinuityNativeHttpOptions extends ContinuityAdoptionOptions{readonly preparationsEnabled:boolean;readonly decisionsEnabled:boolean}
const HOST=Symbol('camery.continuity-native');
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'continuity native HTTP input',32768);
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
class ContinuityNativeHost{
  private readonly app:ContinuityAdoptionApplication|null;
  constructor(private readonly tenantId:string,private readonly options?:ContinuityNativeHttpOptions){if(options&&options.tenantId!==tenantId)throw new Error('Continuity native tenant mismatch');this.app=options?new ContinuityAdoptionApplication(options):null;}
  private scope(request:AuthRequest,projectId:string,writing=false){const subject=parseIdentity(request.principal);authorize(subject,this.tenantId,projectId,writing?'candidate:review':'project:read');return {subject,projectId};}
  private application(){if(!this.app)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','continuity native host unavailable');return this.app;}
  capabilities(request:AuthRequest,projectId:string){const context=this.scope(request,projectId),permitted=permissionsFor(context.subject,this.tenantId,projectId).includes('candidate:review');return {contractVersion:1,projectKey:projectId,enabled:this.app!==null,canPrepare:this.app!==null&&this.options?.preparationsEnabled===true&&permitted,canDecide:this.app!==null&&this.options?.decisionsEnabled===true&&permitted,canReadNextConstraints:this.app!==null&&!!this.options?.continuity.describeSource};}
  private idempotency(request:AuthRequest,id:string){const count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];if(count!==1||typeof key!=='string'||!accessId.safeParse(key).success||key!==id)throw new ProjectApplicationError('INVALID_INPUT','continuity native idempotency key');}
  private view(candidate:LedgerNativeCandidate){return {...candidate,canAdopt:candidate.canAdopt&&this.options?.decisionsEnabled===true,canReject:candidate.canReject&&this.options?.decisionsEnabled===true};}
  async prepare(request:AuthRequest,projectId:string,input:unknown,record=false){
    const context=this.scope(request,projectId,!record),command=capture(LedgerNativePrepareCommandSchema,input);
    if(!record){this.idempotency(request,command.applicationId);if(this.options?.preparationsEnabled!==true)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','continuity native preparations disabled');}
    return this.view(await(record?this.application().preparationRecord({...context,command}):this.application().prepare({...context,command})));
  }
  async candidate(request:AuthRequest,projectId:string,input:unknown){const context=this.scope(request,projectId),command=capture(LedgerNativeCandidateQuerySchema,input);return this.view(await this.application().candidate({...context,...command}));}
  async decide(request:AuthRequest,projectId:string,input:unknown,record=false){
    const context=this.scope(request,projectId,!record),command=capture(LedgerNativeDecisionCommandSchema,input);
    if(!record){this.idempotency(request,command.requestId);if(this.options?.decisionsEnabled!==true)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','continuity native decisions disabled');}
    const receipt=await(record?this.application().decisionRecord({...context,command}):this.application().decide({...context,command}));
    return {contractVersion:1,tenantId:this.tenantId,projectKey:projectId,actorKey:context.subject.userId,commandDigest:projectCommandDigest(command,32768),receipt,sourceStatus:'historical_transaction'};
  }
  async receipts(request:AuthRequest,projectId:string,input:unknown){const context=this.scope(request,projectId),{candidateId,...command}=capture(LedgerNativeReceiptQuerySchema,input);return this.application().receiptMessages({...context,candidateId,command});}
  private async proofData(request:AuthRequest,projectId:string,candidateId:string){const context=this.scope(request,projectId),proof=await this.application().proof({...context,candidateId}),previous=proof.previous,receipt=proof.receipt,value=continuityValueBytes(proof);return {context,value,header:{contractVersion:1,tenantId:this.tenantId,projectKey:projectId,candidateId,nativeProjectId:previous.target.projectId,episodeId:previous.ledger.episodeId,sourceCandidateId:previous.id,proofDigest:previous.digest,receiptDigest:receipt.digest,ledgerDigest:receipt.ledgerDigest,bindingDigest:receipt.bindingDigest,reviewDigest:receipt.reviewDigest,snapshot:receipt.snapshot,fromRevision:receipt.fromRevision,toRevision:receipt.toRevision,actorId:receipt.actor.id,at:receipt.at,record:value.reference,sourceStatus:'historical_native_proof',currentness:'not_checked',humanHandoffConfirmed:false}};}
  async proof(request:AuthRequest,projectId:string,input:unknown){const {candidateId}=capture(LedgerNativeCandidateQuerySchema,input);return (await this.proofData(request,projectId,candidateId)).header;}
  private valuePage(context:ReturnType<ContinuityNativeHost['scope']>,binding:Record<string,unknown>,value:ReturnType<typeof continuityValueBytes>,query:{expectedDigest:string;cursor?:string|undefined;limit?:number|undefined}){
    if(value.reference.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','continuity native value changed');const authority={...binding,tenantId:this.tenantId,projectId:context.projectId,userId:context.subject.userId,sessionId:context.subject.sessionId,digest:value.reference.digest},offset=query.cursor?decodeReadCursor(authority,query.cursor,position).offset:0;if(offset>=value.data.length)throw new ProjectApplicationError('INVALID_INPUT','continuity native value offset');const end=Math.min(offset+(query.limit??65536),value.data.length);return {total:value.data.length,offset,data:value.data.subarray(offset,end).toString('base64url'),nextCursor:end<value.data.length?encodeReadCursor(authority,{offset:end}):null};
  }
  async proofValue(request:AuthRequest,projectId:string,input:unknown){const query=capture(LedgerNativeProofValueQuerySchema,input),loaded=await this.proofData(request,projectId,query.candidateId);if(loaded.header.proofDigest!==query.expectedProofDigest)throw new ProjectApplicationError('CONFLICT','continuity native proof changed');return {contractVersion:1,tenantId:this.tenantId,projectKey:projectId,candidateId:query.candidateId,proofDigest:loaded.header.proofDigest,digest:loaded.value.reference.digest,...this.valuePage(loaded.context,{kind:'continuity-adopted-proof',candidateId:query.candidateId,proofDigest:loaded.header.proofDigest},loaded.value,query)};}
  async candidateValue(request:AuthRequest,projectId:string,input:unknown){const query=capture(LedgerNativeCandidateValueQuerySchema,input),context=this.scope(request,projectId),bundle=await this.application().readBundle({...context,candidateId:query.candidateId});if(bundle.binding.digest!==query.expectedBindingDigest)throw new ProjectApplicationError('CONFLICT','continuity native binding changed');const value=continuityValueBytes(query.section==='request'?bundle.material.execution.mapping.request:bundle.material.execution.mapping.snapshot);return {contractVersion:1,tenantId:this.tenantId,projectKey:projectId,candidateId:query.candidateId,bindingDigest:bundle.binding.digest,section:query.section,digest:value.reference.digest,...this.valuePage(context,{kind:'continuity-native-candidate',candidateId:query.candidateId,bindingDigest:bundle.binding.digest,section:query.section},value,query)};}
  async nextConstraints(request:AuthRequest,projectId:string,input:unknown){const query=capture(ContinuityNextQuerySchema,input),context=this.scope(request,projectId);return (await this.application().nextConstraintsBundle({...context,...query})).header;}
  async nextValue(request:AuthRequest,projectId:string,input:unknown){const query=capture(ContinuityNextValueQuerySchema,input),context=this.scope(request,projectId),loaded=await this.application().nextConstraintsBundle({...context,candidateId:query.candidateId});if(loaded.header.constraintDigest!==query.expectedConstraintDigest)throw new ProjectApplicationError('CONFLICT','continuity next constraints changed');const value=loaded.values[query.section];return {contractVersion:1,tenantId:this.tenantId,projectKey:projectId,candidateId:query.candidateId,constraintDigest:loaded.header.constraintDigest,section:query.section,digest:value.reference.digest,...this.valuePage(context,{kind:'continuity-next-constraints',candidateId:query.candidateId,constraintDigest:loaded.header.constraintDigest,section:query.section},value,query)};}
}
async function response<S extends z.ZodType>(schema:S,action:()=>unknown):Promise<z.infer<S>>{try{const value=await action();try{return captureProjectCommand(schema,value,'continuity native HTTP response',983040);}catch{throw new ProjectApplicationError('STORAGE_FAILED','continuity native acknowledgement boundary');}}catch(error){if(error instanceof AccessError||error instanceof ProjectApplicationError||error instanceof ProjectIdentityError||error instanceof VersionPersistenceError)throw error;if(error instanceof ContinuityError){if(error.code==='FORBIDDEN')throw new AccessError('FORBIDDEN');throw new ProjectApplicationError(error.code==='NOT_FOUND'?'NOT_FOUND':error.code==='INPUT_LIMIT'?'INPUT_LIMIT':['CONFLICT','INCOMPLETE','UNADOPTED_SNAPSHOT'].includes(error.code)?'CONFLICT':['INVALID_INPUT','INVALID_REFERENCE'].includes(error.code)?'INVALID_INPUT':'STORAGE_FAILED','continuity native repository');}throw new ProjectApplicationError('STORAGE_FAILED','continuity native HTTP operation');}}
@Controller('api/v1/projects/:projectId/continuity-native')
class ContinuityNativeController{
  constructor(@Inject(HOST) private readonly host:ContinuityNativeHost){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() r:AuthRequest,@Param('projectId') p:string){return response(LedgerNativeCapabilitiesSchema,()=>this.host.capabilities(r,p));}
  @Post('preparations') @RequireAccess('candidate:review')
  prepare(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(LedgerNativeCandidateSchema,()=>this.host.prepare(r,p,b));}
  @Post('preparation-record') @RequireAccess('project:read')
  preparationRecord(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(LedgerNativeCandidateSchema,()=>this.host.prepare(r,p,b,true));}
  @Post('candidate') @RequireAccess('project:read')
  candidate(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(LedgerNativeCandidateSchema,()=>this.host.candidate(r,p,b));}
  @Post('decisions') @RequireAccess('candidate:review')
  decide(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(LedgerNativeDecisionReceiptSchema,()=>this.host.decide(r,p,b));}
  @Post('decision-record') @RequireAccess('project:read')
  decisionRecord(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(LedgerNativeDecisionReceiptSchema,()=>this.host.decide(r,p,b,true));}
  @Post('receipts') @RequireAccess('project:read')
  receipts(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(CandidateReceiptPageSchema,()=>this.host.receipts(r,p,b));}
  @Post('proof') @RequireAccess('project:read')
  proof(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(LedgerNativeProofSchema,()=>this.host.proof(r,p,b));}
  @Post('proof-value') @RequireAccess('project:read')
  proofValue(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(LedgerNativeProofValuePageSchema,()=>this.host.proofValue(r,p,b));}
  @Post('candidate-value') @RequireAccess('project:read')
  candidateValue(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(LedgerNativeCandidateValuePageSchema,()=>this.host.candidateValue(r,p,b));}
  @Post('next-constraints') @RequireAccess('project:read')
  nextConstraints(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(ContinuityNextHeaderSchema,()=>this.host.nextConstraints(r,p,b));}
  @Post('next-value') @RequireAccess('project:read')
  nextValue(@Req() r:AuthRequest,@Param('projectId') p:string,@Body() b:unknown){return response(ContinuityNextValuePageSchema,()=>this.host.nextValue(r,p,b));}
}
@Module({})
export class ContinuityNativeModule{static register(tenantId:string,options?:ContinuityNativeHttpOptions):DynamicModule{return {module:ContinuityNativeModule,controllers:[ContinuityNativeController],providers:[{provide:HOST,useValue:new ContinuityNativeHost(tenantId,options)}]};}}
