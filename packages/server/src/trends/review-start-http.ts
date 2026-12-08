import {Body,Controller,Get,Inject,Module,Param,Post,Req,type DynamicModule} from '@nestjs/common';
import {TREND_REVIEW_START_BYTES,TrendReviewStartCapabilitiesSchema,TrendReviewPreparationSchema,TrendReviewStartCommandSchema,TrendReviewStartReceiptSchema} from '@camery/ir/trend-review-start';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {trendReaderResponse} from './reader-response.js';
import {TrendReviewStartApplication} from './review-start-application.js';
import type {TrendReviewStartOptions} from './review-start-options.js';
import {TrendReviewSourcesSchema,TrendReviewSourceTextSchema,TrendReviewConfigurationsSchema} from '@camery/ir/trend-review-sources';
import {TrendReviewProgressSchema} from '@camery/ir/trend-review-progress';
import {TrendReviewCatalogPageSchema,TrendReviewSelectionSchema} from '@camery/ir/trend-review-catalog';
import {TrendReviewQuestionsPageSchema} from '@camery/ir/trend-review-questions';
import {TrendReviewAnswerCapabilitiesSchema,TrendReviewAnswerCommandSchema,TrendReviewAnswerReceiptSchema,TREND_REVIEW_ANSWER_BYTES} from '@camery/ir/trend-review-answer';
import {TrendReviewAnswerApplication} from './review-answer-application.js';
import {TrendReviewInboxCapabilitiesSchema,TrendReviewInboxPageSchema} from '@camery/ir/trend-review-inbox';

const APPLICATION=Symbol('camery.trend-review-start');
const ANSWERS=Symbol('camery.trend-review-answers');
@Controller('api/v1/projects/:projectId/trend-review-start')
class TrendReviewStartController{
  constructor(@Inject(APPLICATION) private readonly application:TrendReviewStartApplication,@Inject(ANSWERS) private readonly answers:TrendReviewAnswerApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return trendReaderResponse(TrendReviewStartCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('sources') @RequireAccess('project:read')
  sources(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewSourcesSchema,()=>this.application.sources({subject:request.principal,projectId,command}));}
  @Post('source-text') @RequireAccess('project:read')
  sourceText(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewSourceTextSchema,()=>this.application.sourceText({subject:request.principal,projectId,command}));}
  @Post('configurations') @RequireAccess('project:read')
  configurations(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewConfigurationsSchema,()=>this.application.configurations({subject:request.principal,projectId,command}));}
  @Post('preparation') @RequireAccess('project:read')
  preparation(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewPreparationSchema,()=>this.application.preparation({subject:request.principal,projectId,command}));}
  @Post('record') @RequireAccess('project:read')
  record(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewStartReceiptSchema,()=>this.application.record({subject:request.principal,projectId,command}));}
  @Post('progress') @RequireAccess('project:read')
  progress(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewProgressSchema,()=>this.application.progress({subject:request.principal,projectId,command}));}
  @Post('catalog') @RequireAccess('project:read')
  catalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewCatalogPageSchema,()=>this.application.catalog({subject:request.principal,projectId,command}));}
  @Post('selection') @RequireAccess('project:read')
  selection(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewSelectionSchema,()=>this.application.selection({subject:request.principal,projectId,command}));}
  @Post('questions') @RequireAccess('project:read')
  questions(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewQuestionsPageSchema,()=>this.application.questions({subject:request.principal,projectId,command}));}
  @Get('question-inbox-capabilities') @RequireAccess('project:read')
  questionInboxCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return trendReaderResponse(TrendReviewInboxCapabilitiesSchema,()=>this.application.questionInboxCapabilities({subject:request.principal,projectId}));}
  @Post('question-inbox') @RequireAccess('project:read')
  questionInbox(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewInboxPageSchema,()=>this.application.questionInbox({subject:request.principal,projectId,command}));}
  @Get('answer-capabilities') @RequireAccess('project:read')
  answerCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return trendReaderResponse(TrendReviewAnswerCapabilitiesSchema,()=>this.answers.capabilities({subject:request.principal,projectId}));}
  @Post('answer-record') @RequireAccess('project:read')
  answerRecord(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewAnswerReceiptSchema,()=>this.answers.record({subject:request.principal,projectId,command}));}
  @Post('answers') @RequireAccess('candidate:write')
  answer(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return trendReaderResponse(TrendReviewAnswerReceiptSchema,()=>{
    const command=captureProjectCommand(TrendReviewAnswerCommandSchema,input,'trend review original answer',TREND_REVIEW_ANSWER_BYTES),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];
    if(count!==1||typeof key!=='string'||key!==command.signalId)throw new ProjectApplicationError('INVALID_INPUT','original answer idempotency key');return this.answers.answer({subject:request.principal,projectId,command});
  });}
  @Post('intents') @RequireAccess('task:run')
  start(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return trendReaderResponse(TrendReviewStartReceiptSchema,()=>{
    const command=captureProjectCommand(TrendReviewStartCommandSchema,input,'trend review start command',TREND_REVIEW_START_BYTES),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];
    if(count!==1||typeof key!=='string'||key!==command.taskId)throw new ProjectApplicationError('INVALID_INPUT','trend review idempotency key');return this.application.start({subject:request.principal,projectId,command});
  });}
}
@Module({})
export class TrendReviewStartModule{static register(tenantId:string,options?:TrendReviewStartOptions):DynamicModule{return {module:TrendReviewStartModule,controllers:[TrendReviewStartController],providers:[{provide:APPLICATION,useValue:new TrendReviewStartApplication(tenantId,options)},{provide:ANSWERS,useValue:new TrendReviewAnswerApplication(tenantId,options)}]};}}
