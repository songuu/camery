import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {ScreenplayLedgerReviewCapabilitiesSchema,ScreenplayLedgerReviewContextSchema,ScreenplayLedgerReviewIssuesPageSchema,ScreenplayLedgerReviewValuePageSchema,ScreenplayLedgerReviewReceiptSchema} from '@camery/ir/screenplay-ledger-review';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {RequireAccess,type AuthRequest} from '../policy.js';
import type {EditorialOptions} from './options.js';
import {screenplayLedgerResponse as response} from './screenplay-ledger-http.js';
import {ScreenplayLedgerReviewApplication} from './screenplay-ledger-review-application.js';
const APPLICATION=Symbol('camery.screenplay-ledger-review');
@Controller('api/v1/projects/:projectId/editorial/screenplay-ledger-review')
class ScreenplayLedgerReviewController{
  constructor(@Inject(APPLICATION) private readonly application:ScreenplayLedgerReviewApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(ScreenplayLedgerReviewCapabilitiesSchema,()=>this.application.reviewCapabilities({subject:request.principal,projectId}));}
  @Post('context') @RequireAccess('project:read')
  context(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerReviewContextSchema,()=>this.application.context({subject:request.principal,projectId,command}));}
  @Post('issues') @RequireAccess('project:read')
  issues(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerReviewIssuesPageSchema,()=>this.application.issues({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerReviewValuePageSchema,()=>this.application.contextValue({subject:request.principal,projectId,command}));}
  @Post('reviews') @RequireAccess('candidate:review')
  review(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerReviewReceiptSchema,()=>this.application.saveReview({subject:request.principal,projectId,command}));}
  @Post('record') @RequireAccess('project:read')
  record(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerReviewReceiptSchema,()=>this.application.reviewRecord({subject:request.principal,projectId,command}));}
  @Post('record-value') @RequireAccess('project:read')
  recordValue(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerReviewValuePageSchema,()=>this.application.reviewRecordValue({subject:request.principal,projectId,command}));}
}
@Module({})
export class ScreenplayLedgerReviewModule{static register(tenantId:string,options?:EditorialOptions,identities?:ProjectApplicationOptions['identities']):DynamicModule{return {module:ScreenplayLedgerReviewModule,controllers:[ScreenplayLedgerReviewController],providers:[{provide:APPLICATION,useValue:new ScreenplayLedgerReviewApplication(tenantId,options,identities)}]};}}
