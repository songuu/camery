import {Body,Controller,Inject,Module,Param,Post,Req,type DynamicModule} from '@nestjs/common';
import {AccessError} from '@camery/access';
import {VersioningError} from '@camery/versioning';
import {WorkbenchCompensationPreviewSchema,WorkbenchCompensationDraftCreateSchema,WORKBENCH_COMPENSATION_BYTES} from '@camery/ir/workbench-compensation';
import {WorkbenchDraftReceiptSchema,WORKBENCH_DRAFT_RECORD_BYTES} from '@camery/ir/workbench-draft';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {ProjectIdentityError} from '../projects/contracts.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {WorkbenchCompensationApplication} from './compensation.js';
import {WorkbenchDraftError} from './draft-data.js';
import {ProjectApplication} from '../projects/application.js';
import type {ProjectApplicationOptions} from '../projects/options.js';

const APPLICATION=Symbol('camery.workbench-compensation');
const PROJECTS=Symbol('camery.workbench-compensation-projects');
@Controller('api/v1/projects/:projectId/workbench/candidates/:candidateId')
class WorkbenchCompensationController{
  constructor(@Inject(APPLICATION) private readonly application:WorkbenchCompensationApplication,@Inject(PROJECTS) private readonly projects:ProjectApplication|null){}
  @Post('compensation-drafts') @RequireAccess('candidate:write')
  async createDraft(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('candidateId') candidateId:string,@Body() input:unknown){
    try{
      const command=captureProjectCommand(WorkbenchCompensationDraftCreateSchema,input,'compensation original draft HTTP command',65536),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];
      if(count!==1||typeof key!=='string'||key!==command.requestKey)throw new ProjectApplicationError('INVALID_INPUT','compensation original draft idempotency key');
      if(!this.projects)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','compensation draft project host unavailable');
      return captureProjectCommand(WorkbenchDraftReceiptSchema,await this.projects.createWorkbenchCompensationDraft({subject:request.principal,projectId,candidateId,requestKey:key,command}),'compensation original author draft HTTP receipt',WORKBENCH_DRAFT_RECORD_BYTES+65536);
    }catch(problem){if(problem instanceof WorkbenchDraftError||problem instanceof AccessError||problem instanceof ProjectIdentityError||problem instanceof ProjectApplicationError)throw problem;throw new ProjectApplicationError('STORAGE_FAILED','compensation draft repository');}
  }
  @Post('compensation-preview') @RequireAccess('candidate:write')
  async preview(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('candidateId') candidateId:string,@Body() command:unknown){
    try{return captureProjectCommand(WorkbenchCompensationPreviewSchema,await this.application.preview({subject:request.principal,projectId,candidateId,command}),'compensation HTTP preview',WORKBENCH_COMPENSATION_BYTES);}
    catch(problem){
      if(problem instanceof AccessError||problem instanceof ProjectIdentityError||problem instanceof ProjectApplicationError)throw problem;
      if(problem instanceof VersioningError)throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='MISSING_CHANGE'?'NOT_FOUND':['UNDO_NOT_ADOPTED','UNDO_HISTORY_INVALID','UNDO_SELECTION'].includes(problem.code)?'CONFLICT':'STORAGE_FAILED','compensation original history/current values');
      throw new ProjectApplicationError('STORAGE_FAILED','compensation preview repository');
    }
  }
}
@Module({})
export class WorkbenchCompensationModule{static register(tenantId:string,options?:ProjectApplicationOptions):DynamicModule{return {module:WorkbenchCompensationModule,controllers:[WorkbenchCompensationController],providers:[{provide:APPLICATION,useValue:new WorkbenchCompensationApplication(tenantId,options)},{provide:PROJECTS,useValue:options?new ProjectApplication(options):null}]};}}
