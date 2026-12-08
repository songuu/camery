import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {AccessError,authorize,parseIdentity,permissionsFor,accessId} from '@camery/access';
import type {z} from 'zod';
import {ScreenplayError} from '@camery/script/screenplay';
import {VersioningError} from '@camery/versioning';
import {VersionPersistenceError} from '@camery/versioning/node';
import {ScreenplayFinalizationCapabilitiesSchema,ScreenplayFinalizeCommandSchema,ScreenplayFinalizeReceiptSchema} from '@camery/ir/screenplay-finalization';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {ProjectIdentityError} from './contracts.js';
import {captureProjectCommand} from './project-command-data.js';
import type {SharedCandidateHttpOptions} from './shared-candidate-http.js';

const HOST=Symbol('camery.screenplay-finalization');
/** Delegate to the original reviewed-source journal and native submission transaction. */
class ScreenplayFinalizationHost{
  constructor(private readonly tenantId:string,private readonly options?:SharedCandidateHttpOptions){if(options&&options.tenantId!==tenantId)throw new Error('Screenplay finalization tenant mismatch');}
  private scope(request:AuthRequest,projectId:string,writing=false){const subject=parseIdentity(request.principal);authorize(subject,this.tenantId,projectId,writing?'candidate:review':'project:read');return subject;}
  capabilities(request:AuthRequest,projectId:string){const subject=this.scope(request,projectId),enabled=!!this.options?.screenplay?.prepareScreenplay,canPrepare=enabled&&this.options?.screenplayFinalizationEnabled===true&&permissionsFor(subject,this.tenantId,projectId).includes('candidate:review');return {contractVersion:1 as const,projectKey:projectId,enabled,canPrepare,reason:!enabled?'not_configured':!this.options?.screenplayFinalizationEnabled?'preparations_disabled':!canPrepare?'role_read_only':null};}
  async prepare(request:AuthRequest,projectId:string,input:unknown){
    const subject=this.scope(request,projectId,true),command=captureProjectCommand(ScreenplayFinalizeCommandSchema,input,'screenplay finalization request',16384);
    const count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];
    if(count!==1||typeof key!=='string'||!accessId.safeParse(key).success||key!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','screenplay finalization idempotency key');
    if(this.options?.screenplayFinalizationEnabled!==true||!this.options.screenplay?.prepareScreenplay)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay finalization preparation unavailable');
    // No fresh pre-read here: the original application recovers its exact journal before checking a new base.
    const candidate=await this.options.screenplay.prepareScreenplay({subject,projectId,command});
    if(candidate.projectKey!==projectId||candidate.sourceCandidateId!==command.sourceCandidateId||candidate.applicationId!==command.applicationId||candidate.baseRevision!==command.expectedSnapshotRevision||candidate.preparation===null||candidate.preparation.requestId!==command.applicationId)throw new ProjectApplicationError('STORAGE_FAILED','screenplay finalization original acknowledgement');
    return candidate;
  }
}
async function response<S extends z.ZodType>(schema:S,action:()=>unknown):Promise<z.infer<S>>{
  try{const value=await action();try{return captureProjectCommand(schema,value,'screenplay finalization response',983040);}catch{throw new ProjectApplicationError('STORAGE_FAILED','screenplay finalization acknowledgement boundary');}}
  catch(error){
    if(error instanceof AccessError||error instanceof ProjectApplicationError||error instanceof ProjectIdentityError||error instanceof VersionPersistenceError)throw error;
    if(error instanceof VersioningError)throw new ProjectApplicationError(error.code==='INPUT_LIMIT'?'INPUT_LIMIT':'CONFLICT','screenplay finalization native submission');
    if(error instanceof ScreenplayError){if(error.code==='FORBIDDEN')throw new AccessError('FORBIDDEN');throw new ProjectApplicationError(error.code==='NOT_FOUND'?'NOT_FOUND':error.code==='INVALID_INPUT'||error.code==='INVALID_REFERENCE'?'INVALID_INPUT':error.code==='INPUT_LIMIT'?'INPUT_LIMIT':error.code==='CONFLICT'||error.code==='INCOMPLETE'?'CONFLICT':'STORAGE_FAILED','screenplay finalization source');}
    throw new ProjectApplicationError('STORAGE_FAILED','screenplay finalization operation');
  }
}
@Controller('api/v1/projects/:projectId/screenplay-finalization')
class ScreenplayFinalizationController{
  constructor(@Inject(HOST) private readonly host:ScreenplayFinalizationHost){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(ScreenplayFinalizationCapabilitiesSchema,()=>this.host.capabilities(request,projectId));}
  @Post('candidates') @RequireAccess('candidate:review')
  prepare(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayFinalizeReceiptSchema,()=>this.host.prepare(request,projectId,command));}
}
@Module({})
export class ScreenplayFinalizationModule{
  static register(tenantId:string,options?:SharedCandidateHttpOptions):DynamicModule{return {module:ScreenplayFinalizationModule,controllers:[ScreenplayFinalizationController],providers:[{provide:HOST,useValue:new ScreenplayFinalizationHost(tenantId,options)}]};}
}
