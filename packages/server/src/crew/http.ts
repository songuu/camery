import {Body,Controller,Get,Inject,Module,Post,Param,Query,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {z} from 'zod';
import {CrewCapabilitiesSchema,CrewSummarySchema,CrewTaskPageSchema,CrewQuestionPageSchema,CrewQuestionSchema,CrewTaskQuerySchema,CrewQuestionQuerySchema,CrewAnswerCommandSchema} from '@camery/ir/crew';
import {RequireAccess} from '../policy.js';
import type {AuthRequest} from '../policy.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {CrewApplication} from './application.js';
import {CrewError} from './contracts.js';
import type {CrewOptions} from './contracts.js';

const SERVICE=Symbol('camery.crew');
function parse<S extends z.ZodType>(schema:S,value:unknown):z.infer<S>{const result=schema.safeParse(value);if(!result.success)throw new CrewError('INVALID_INPUT');return result.data;}
async function response<S extends z.ZodType>(schema:S,result:unknown):Promise<z.infer<S>>{
  try{return captureProjectCommand(schema,await result,'crew response',983040);}
  catch(error){if(error instanceof CrewError)throw error;if(error instanceof z.ZodError)throw new CrewError('INVALID_INPUT');throw new CrewError('STORAGE_FAILED');}
}
@Controller('api/v1/projects/:projectId/crew')
class CrewController{
  constructor(@Inject(SERVICE) private readonly application:CrewApplication|null){}
  private app(){if(!this.application)throw new CrewError('UNAVAILABLE');return this.application;}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(CrewCapabilitiesSchema,this.application?.capabilities({subject:request.principal,projectId})??{contractVersion:1,projectId,enabled:false,canAnswer:false});}
  @Get('summary') @RequireAccess('project:read')
  summary(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(CrewSummarySchema,this.app().summary({subject:request.principal,projectId}));}
  @Get('tasks') @RequireAccess('project:read')
  tasks(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() query:unknown){return response(CrewTaskPageSchema,this.app().tasks({subject:request.principal,projectId,query:parse(CrewTaskQuerySchema,query)}));}
  @Get('questions') @RequireAccess('project:read')
  questions(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() query:unknown){return response(CrewQuestionPageSchema,this.app().questions({subject:request.principal,projectId,query:parse(CrewQuestionQuerySchema,query)}));}
  @Post('answers') @RequireAccess('candidate:write')
  answer(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(CrewQuestionSchema,this.app().answer({subject:request.principal,projectId,command:parse(CrewAnswerCommandSchema,command)}));}
}
@Module({})
export class CrewModule{
  static register(options?:CrewOptions):DynamicModule{return {module:CrewModule,controllers:[CrewController],providers:[{provide:SERVICE,useValue:options?new CrewApplication(options):null}]};}
}
