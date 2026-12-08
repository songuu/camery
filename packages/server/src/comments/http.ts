import {Body,Controller,Get,Inject,Module,Post,Param,Query,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {AccessError} from '@camery/access';
import {z} from 'zod';
import {LineCommentReceiptSchema} from '@camery/ir/line-comments';
import {LineCommentCapabilitiesSchema,LineCommentThreadPageSchema,LineCommentThreadDetailSchema,LineCommentMessagesPageSchema,LineCommentSourceSchema,LineCommentHistorySchema} from '@camery/ir/line-comments-http';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {ProjectIdentityError} from '../projects/contracts.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {LineCommentsHttpApplication,type LineCommentsHttpOptions} from './http-application.js';
import {LineCommentError} from './contracts.js';
import {commentSnapshot} from './data.js';

const SERVICE=Symbol('camery.line-comments');
async function response<S extends z.ZodType>(schema:S,read:()=>unknown):Promise<z.infer<S>>{
  try{const parsed=schema.safeParse(commentSnapshot(await read(),983040));if(!parsed.success)throw new LineCommentError('STORAGE_FAILED','response contract');return parsed.data;}
  catch(error){if(error instanceof LineCommentError||error instanceof AccessError||error instanceof ProjectIdentityError||error instanceof ProjectApplicationError)throw error;throw new LineCommentError('STORAGE_FAILED','HTTP operation');}
}
@Controller('api/v1/projects/:projectId/line-comments')
class LineCommentsController{
  constructor(@Inject(SERVICE) private readonly application:LineCommentsHttpApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(LineCommentCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('source') @RequireAccess('project:read')
  source(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() query:unknown){return response(LineCommentSourceSchema,()=>this.application.source({subject:request.principal,projectId,query}));}
  @Post('historical-source') @RequireAccess('project:read')
  historicalSource(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() query:unknown){return response(LineCommentHistorySchema,()=>this.application.historicalSource({subject:request.principal,projectId,query}));}
  @Get('threads') @RequireAccess('project:read')
  threads(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() query:unknown){return response(LineCommentThreadPageSchema,()=>this.application.threads({subject:request.principal,projectId,query}));}
  @Get('threads/:threadId') @RequireAccess('project:read')
  thread(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('threadId') threadId:string){return response(LineCommentThreadDetailSchema,()=>this.application.thread({subject:request.principal,projectId,threadId}));}
  @Get('threads/:threadId/messages') @RequireAccess('project:read')
  messages(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('threadId') threadId:string,@Query() query:unknown){return response(LineCommentMessagesPageSchema,()=>this.application.messages({subject:request.principal,projectId,threadId,query}));}
  @Post('threads') @RequireAccess('candidate:write')
  create(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(LineCommentReceiptSchema,()=>this.application.create({subject:request.principal,projectId,command}));}
  @Post('replies') @RequireAccess('candidate:write')
  reply(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(LineCommentReceiptSchema,()=>this.application.reply({subject:request.principal,projectId,command}));}
  @Post('status') @RequireAccess('candidate:write')
  status(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(LineCommentReceiptSchema,()=>this.application.setStatus({subject:request.principal,projectId,command}));}
}
@Module({})
export class LineCommentsModule{
  static register(tenantId:string,options?:LineCommentsHttpOptions):DynamicModule{return {module:LineCommentsModule,controllers:[LineCommentsController],providers:[{provide:SERVICE,useValue:new LineCommentsHttpApplication(tenantId,options)}]};}
}
