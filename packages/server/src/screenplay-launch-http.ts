import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {ScreenplayLaunchCapabilitiesSchema,ScreenplayLaunchCommandSchema,ScreenplayLaunchReceiptSchema} from '@camery/ir/screenplay-launch';
import {ScreenplayPrepareSourceSchema,ScreenplayPrepareValuePageSchema} from '@camery/ir/screenplay-prepare';
import {RequireAccess,type AuthRequest} from './policy.js';
import {editorialResponse} from './editorial/response.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand} from './projects/project-command-data.js';
import type {ProjectApplicationOptions} from './projects/options.js';
import type {ScreenplayLaunchOptions} from './screenplay-launch-options.js';
import type {AdaptationProductionReadOptions} from './adaptation-production-read-options.js';
import {ScreenplayLaunchApplication} from './screenplay-launch-application.js';
import {ScreenplayTaskApplication} from './screenplay-task-application.js';
import {ScreenplayTaskCapabilitiesSchema,ScreenplayTaskHeaderSchema,ScreenplayTaskValuePageSchema} from '@camery/ir/screenplay-task';
import {ScreenplayRunCatalogPageSchema} from '@camery/ir/screenplay-run-catalog';
import {ScreenplayProductionCapabilitiesSchema,ScreenplayProductionCatalogPageSchema,ScreenplayProductionRecordSchema} from '@camery/ir/screenplay-production';
import {ScreenplayProductionApplication} from './screenplay-production-application.js';
import {ProductionChainSchema} from '@camery/ir/production-chain';
import {ScreenplayProductionStartApplication} from './screenplay-production-start-application.js';
import {ScreenplayProductionStartCapabilitiesSchema,ScreenplayProductionSourceSchema,ScreenplayProductionStartCommandSchema,ScreenplayProductionStartReceiptSchema} from '@camery/ir/screenplay-production-start';
const APPLICATION=Symbol('camery.screenplay-launch');
const TASKS=Symbol('camery.screenplay-task-reader');
const PRODUCTIONS=Symbol('camery.screenplay-production-reader');
const PRODUCTION_START=Symbol('camery.screenplay-production-start');
@Controller('api/v1/projects/:projectId/editorial/screenplay-launch')
class ScreenplayLaunchController{
  constructor(@Inject(APPLICATION) private readonly application:ScreenplayLaunchApplication,@Inject(TASKS) private readonly taskReader:ScreenplayTaskApplication,@Inject(PRODUCTIONS) private readonly productionReader:ScreenplayProductionApplication,@Inject(PRODUCTION_START) private readonly productionStart:ScreenplayProductionStartApplication){}
  @Get('production-start-capabilities') @RequireAccess('project:read')
  productionStartCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ScreenplayProductionStartCapabilitiesSchema,()=>this.productionStart.capabilities({subject:request.principal,projectId}));}
  @Post('production-source') @RequireAccess('project:read')
  productionSource(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayProductionSourceSchema,()=>this.productionStart.source({subject:request.principal,projectId,command}));}
  @Post('production-start-record') @RequireAccess('project:read')
  productionStartRecord(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayProductionStartReceiptSchema,()=>this.productionStart.record({subject:request.principal,projectId,command}));}
  @Post('production-intents') @RequireAccess('candidate:write')
  productionIntent(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return editorialResponse(ScreenplayProductionStartReceiptSchema,()=>{const command=captureProjectCommand(ScreenplayProductionStartCommandSchema,input,'screenplay production start command',32768),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];if(count!==1||typeof key!=='string'||key!==command.productionId)throw new ProjectApplicationError('INVALID_INPUT','screenplay production idempotency key');return this.productionStart.start({subject:request.principal,projectId,command});});}
  @Get('production-capabilities') @RequireAccess('project:read')
  productionCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ScreenplayProductionCapabilitiesSchema,()=>this.productionReader.capabilities({subject:request.principal,projectId}));}
  @Post('production-catalog') @RequireAccess('project:read')
  productionCatalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayProductionCatalogPageSchema,()=>this.productionReader.catalog({subject:request.principal,projectId,command}));}
  @Post('production-record') @RequireAccess('project:read')
  productionRecord(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayProductionRecordSchema,()=>this.productionReader.record({subject:request.principal,projectId,command}));}
  @Post('production-chain') @RequireAccess('project:read')
  productionChain(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ProductionChainSchema,()=>this.productionReader.chain({subject:request.principal,projectId,command}));}
  @Get('task-capabilities') @RequireAccess('project:read')
  taskCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ScreenplayTaskCapabilitiesSchema,()=>this.taskReader.capabilities({subject:request.principal,projectId}));}
  @Post('task') @RequireAccess('project:read')
  task(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayTaskHeaderSchema,()=>this.taskReader.header({subject:request.principal,projectId,command}));}
  @Post('task-value') @RequireAccess('project:read')
  taskValue(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayTaskValuePageSchema,()=>this.taskReader.value({subject:request.principal,projectId,command}));}
  @Post('run-catalog') @RequireAccess('project:read')
  catalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayRunCatalogPageSchema,()=>this.application.catalog({subject:request.principal,projectId,command}));}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ScreenplayLaunchCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('source') @RequireAccess('project:read')
  source(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayPrepareSourceSchema,()=>this.application.source({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayPrepareValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
  @Post('runs') @RequireAccess('candidate:write')
  start(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return editorialResponse(ScreenplayLaunchReceiptSchema,()=>{const command=captureProjectCommand(ScreenplayLaunchCommandSchema,input,'screenplay launch request',32768),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];if(count!==1||typeof key!=='string'||key!==command.runId)throw new ProjectApplicationError('INVALID_INPUT','screenplay launch idempotency key');return this.application.start({subject:request.principal,projectId,command});});}
  @Post('run-record') @RequireAccess('project:read')
  record(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayLaunchReceiptSchema,()=>this.application.record({subject:request.principal,projectId,command}));}
}
@Module({})
export class ScreenplayLaunchModule{static register(tenantId:string,options?:ScreenplayLaunchOptions,identities?:ProjectApplicationOptions['identities'],upstream?:AdaptationProductionReadOptions):DynamicModule{return {module:ScreenplayLaunchModule,controllers:[ScreenplayLaunchController],providers:[{provide:PRODUCTION_START,useValue:new ScreenplayProductionStartApplication(tenantId,options,identities,upstream)},{provide:TASKS,useValue:new ScreenplayTaskApplication(tenantId,options)},{provide:APPLICATION,useValue:new ScreenplayLaunchApplication(tenantId,options,identities)},{provide:PRODUCTIONS,useValue:new ScreenplayProductionApplication(tenantId,options,identities,upstream)}]};}}
