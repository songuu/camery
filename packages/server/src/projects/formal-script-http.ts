import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {AccessError} from '@camery/access';
import {z} from 'zod';
import {FormalScriptCapabilitiesSchema,FormalScriptCatalogPageSchema,FormalScriptTextPageSchema,FormalScriptLedgerPageSchema,FormalScriptEpisodeSchema} from '@camery/ir/formal-script';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {FormalScriptApplication} from './formal-script-application.js';
import type {ProjectApplicationOptions} from './options.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {ProjectIdentityError} from './contracts.js';
import {captureProjectCommand} from './project-command-data.js';
import {FormalScriptExportHeaderSchema,FormalScriptExportValuePageSchema} from '@camery/ir/formal-script';

const APPLICATION=Symbol('camery.formal-script');
async function response<S extends z.ZodType>(schema:S,read:()=>unknown):Promise<z.infer<S>>{
  try{return captureProjectCommand(schema,await read(),'formal script response',983040);}
  catch(error){if(error instanceof AccessError||error instanceof ProjectApplicationError||error instanceof ProjectIdentityError)throw error;throw new ProjectApplicationError('STORAGE_FAILED','formal script operation');}
}
@Controller('api/v1/projects/:projectId/formal-script')
class FormalScriptController{
  constructor(@Inject(APPLICATION) private readonly application:FormalScriptApplication|null){}
  private app(){if(!this.application)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','formal script host unavailable');return this.application;}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Param('projectId') projectId:string){return response(FormalScriptCapabilitiesSchema,()=>({contractVersion:1,projectKey:projectId,enabled:this.application!==null,readOnly:true}));}
  @Post('catalog') @RequireAccess('project:read')
  catalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(FormalScriptCatalogPageSchema,()=>this.app().catalog({subject:request.principal,projectId,command}));}
  @Post('episode') @RequireAccess('project:read')
  episode(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(FormalScriptEpisodeSchema,()=>this.app().episode({subject:request.principal,projectId,command}));}
  @Post('text') @RequireAccess('project:read')
  text(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(FormalScriptTextPageSchema,()=>this.app().text({subject:request.principal,projectId,command}));}
  @Post('ledger') @RequireAccess('project:read')
  ledger(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(FormalScriptLedgerPageSchema,()=>this.app().ledger({subject:request.principal,projectId,command}));}
  @Post('export-header') @RequireAccess('project:read')
  exportHeader(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(FormalScriptExportHeaderSchema,()=>this.app().exportHeader({subject:request.principal,projectId,command}));}
  @Post('export-value') @RequireAccess('project:read')
  exportValue(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(FormalScriptExportValuePageSchema,()=>this.app().exportValue({subject:request.principal,projectId,command}));}
}
@Module({})
export class FormalScriptModule{
  static register(options?:ProjectApplicationOptions):DynamicModule{return {module:FormalScriptModule,controllers:[FormalScriptController],providers:[{provide:APPLICATION,useValue:options?new FormalScriptApplication(options):null}]};}
}
