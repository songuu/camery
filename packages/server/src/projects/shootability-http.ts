import {Body,Controller,Get,Inject,Module,Post,Param,Query,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {z} from 'zod';
import {ShootabilityCapabilitiesSchema,ShootabilityReportSchema,ShootabilityIssuePageSchema,ShootabilityQuerySchema,ShootabilityEstimateSchema,ShootabilityIssueQuerySchema,ShootabilityIssueSourceQuerySchema,ShootabilityIssueSourcePageSchema,ShootabilityInventoryQuerySchema,ShootabilityInventoryPageSchema} from '@camery/ir/shootability';
import {AccessError} from '@camery/access';
import {VersionPersistenceError} from '@camery/versioning/node';
import {RequireAccess} from '../policy.js';
import type {AuthRequest} from '../policy.js';
import type {ProjectApplicationOptions} from './options.js';
import {ProjectIdentityError} from './contracts.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand} from './project-command-data.js';
import {ShootabilityApplication} from './shootability-application.js';

const APPLICATION=Symbol('camery.shootability');
function parse<S extends z.ZodType>(schema:S,value:unknown):z.infer<S>{const parsed=schema.safeParse(value);if(!parsed.success)throw new ProjectApplicationError('INVALID_INPUT','shootability input');return parsed.data;}
async function response<S extends z.ZodType>(schema:S,result:unknown):Promise<z.infer<S>>{
  try{return captureProjectCommand(schema,await result,'shootability response',983040);}catch(error){if(error instanceof ProjectApplicationError||error instanceof AccessError||error instanceof ProjectIdentityError||error instanceof VersionPersistenceError)throw error;throw new ProjectApplicationError('STORAGE_FAILED','shootability response');}
}
@Controller('api/v1/projects/:projectId/shootability')
class ShootabilityController{
  constructor(@Inject(APPLICATION) private readonly application:ShootabilityApplication|null){}
  private app(){if(!this.application)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','shootability host unavailable');return this.application;}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Param('projectId') projectId:string){return response(ShootabilityCapabilitiesSchema,{contractVersion:1,projectId,enabled:this.application!==null});}
  @Get() @RequireAccess('project:read')
  report(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() command:unknown){return response(ShootabilityReportSchema,this.app().report({subject:request.principal,projectId,command:parse(ShootabilityQuerySchema,command)}));}
  @Post('estimates') @RequireAccess('project:read')
  estimate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ShootabilityReportSchema,this.app().estimate({subject:request.principal,projectId,command:parse(ShootabilityEstimateSchema,command)}));}
  @Post('issues') @RequireAccess('project:read')
  issues(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ShootabilityIssuePageSchema,this.app().issues({subject:request.principal,projectId,command:parse(ShootabilityIssueQuerySchema,command)}));}
  @Post('issue-source') @RequireAccess('project:read')
  issueSource(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ShootabilityIssueSourcePageSchema,this.app().issueSource({subject:request.principal,projectId,command:parse(ShootabilityIssueSourceQuerySchema,command)}));}
  @Post('inventory') @RequireAccess('project:read')
  inventory(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ShootabilityInventoryPageSchema,this.app().inventory({subject:request.principal,projectId,command:parse(ShootabilityInventoryQuerySchema,command)}));}
}
@Module({})
export class ShootabilityModule{
  static register(options?:ProjectApplicationOptions):DynamicModule{return {module:ShootabilityModule,controllers:[ShootabilityController],providers:[{provide:APPLICATION,useValue:options?new ShootabilityApplication(options):null}]};}
}
