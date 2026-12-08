import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {ScreenplayPrepareCapabilitiesSchema,ScreenplayPrepareSourceSchema,ScreenplayPrepareValuePageSchema,ScreenplayPrepareReceiptSchema} from '@camery/ir/screenplay-prepare';
import {RequireAccess,type AuthRequest} from '../policy.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import type {EditorialOptions} from './options.js';
import {editorialResponse} from './response.js';
import {ScreenplayPrepareApplication} from './screenplay-prepare-application.js';

const APPLICATION=Symbol('camery.screenplay-prepare');
@Controller('api/v1/projects/:projectId/editorial/screenplay-prepare')
class ScreenplayPrepareController{
  constructor(@Inject(APPLICATION) private readonly application:ScreenplayPrepareApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ScreenplayPrepareCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('source') @RequireAccess('project:read')
  source(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayPrepareSourceSchema,()=>this.application.source({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayPrepareValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
  @Post('candidates') @RequireAccess('candidate:write')
  prepare(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayPrepareReceiptSchema,()=>this.application.prepare({subject:request.principal,projectId,command}));}
}
@Module({})
export class ScreenplayPrepareModule{
  static register(tenantId:string,options?:EditorialOptions,identities?:ProjectApplicationOptions['identities']):DynamicModule{return {module:ScreenplayPrepareModule,controllers:[ScreenplayPrepareController],providers:[{provide:APPLICATION,useValue:new ScreenplayPrepareApplication(tenantId,options,identities)}]};}
}
