import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {ScreenplayRecordsCapabilitiesSchema,ScreenplayRecordsHeaderSchema,ScreenplayRecordsPageSchema,ScreenplayRecordsValuePageSchema} from '@camery/ir/screenplay-records';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {editorialResponse} from './response.js';
import type {ScreenplayRecordsStore} from './screenplay-records-application.js';
import {ScreenplayReviewApplication} from './screenplay-review-application.js';
import {ScreenplayReviewPreviewSchema,ScreenplayReviewIssuesPageSchema,ScreenplayReviewValuePageSchema,ScreenplayReviewReceiptSchema} from '@camery/ir/screenplay-review';
import {ScreenplayReferencePageSchema} from '@camery/ir/screenplay-review';
import {ScreenplayStructureContextSchema} from '@camery/ir/screenplay-review';
import {ScreenplayCitationCatalogPageSchema,ScreenplayCitationQuotesPageSchema} from '@camery/ir/screenplay-review';
import {ScreenplayPreviousPageSchema} from '@camery/ir/screenplay-review';

const APPLICATION=Symbol('camery.screenplay-records');
@Controller('api/v1/projects/:projectId/editorial/screenplay')
class ScreenplayRecordsController{
  constructor(@Inject(APPLICATION) private readonly application:ScreenplayReviewApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ScreenplayRecordsCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayRecordsHeaderSchema,()=>this.application.header({subject:request.principal,projectId,command}));}
  @Post('page') @RequireAccess('project:read')
  page(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayRecordsPageSchema,()=>this.application.page({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayRecordsValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
  @Post('review-preview') @RequireAccess('project:read')
  preview(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayReviewPreviewSchema,()=>this.application.preview({subject:request.principal,projectId,command}));}
  @Post('reference-catalog') @RequireAccess('project:read')
  references(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayReferencePageSchema,()=>this.application.references({subject:request.principal,projectId,command}));}
  @Post('structure-context') @RequireAccess('project:read')
  structureContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayStructureContextSchema,()=>this.application.structureContext({subject:request.principal,projectId,command}));}
  @Post('review-preview-page') @RequireAccess('project:read')
  issues(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayReviewIssuesPageSchema,()=>this.application.issues({subject:request.principal,projectId,command}));}
  @Post('review-preview-value') @RequireAccess('project:read')
  previewValue(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayReviewValuePageSchema,()=>this.application.previewValue({subject:request.principal,projectId,command}));}
  @Post('citation-catalog') @RequireAccess('project:read')
  citationCatalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayCitationCatalogPageSchema,()=>this.application.citationCatalog({subject:request.principal,projectId,command}));}
  @Post('citation-quotes') @RequireAccess('project:read')
  citationQuotes(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayCitationQuotesPageSchema,()=>this.application.citationQuotes({subject:request.principal,projectId,command}));}
  @Post('previous-ledger') @RequireAccess('project:read')
  previousLedger(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayPreviousPageSchema,()=>this.application.previousLedger({subject:request.principal,projectId,command}));}
  @Post('reviews') @RequireAccess('candidate:review')
  review(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayReviewReceiptSchema,()=>this.application.saveReview({subject:request.principal,projectId,command}));}
}
@Module({})
export class ScreenplayRecordsModule{
  static register(tenantId:string,store?:ScreenplayRecordsStore,writingEnabled=false):DynamicModule{return {module:ScreenplayRecordsModule,controllers:[ScreenplayRecordsController],providers:[{provide:APPLICATION,useValue:new ScreenplayReviewApplication(tenantId,store,writingEnabled)}]};}
}
