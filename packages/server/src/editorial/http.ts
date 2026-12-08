import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {EditorialCapabilitiesSchema,EditorialHeaderSchema,EditorialPageSchema,EditorialValuePageSchema} from '@camery/ir/editorial-review';
import {EditorialRunCatalogCapabilitiesSchema,EditorialRunCatalogPageSchema} from '@camery/ir/editorial-review';
import {EditorialQualityConsumptionSchema} from '@camery/ir/editorial-review';
import {EditorialFindingSourcePageSchema} from '@camery/ir/editorial-review';
import {EditorialComplianceRecordSchema,EditorialComplianceReviewFindingSchema} from '@camery/ir/editorial-compliance-record';
import {QualityNativeSourceCapabilitiesSchema,QualityNativeSourceResultSchema} from '@camery/ir/quality-launch';
import {EditorialNativeQualitySourceApplication} from './native-quality-source-application.js';
import {EditorialNativeConsumptionSchema} from '@camery/ir/editorial-native-consumption';
import {ComplianceNativeSourceCapabilitiesSchema,ComplianceNativeSourceResultSchema} from '@camery/ir/compliance-launch';
import {EditorialComplianceCoveragePageSchema} from '@camery/ir/editorial-compliance-coverage';
import {EditorialNativeComplianceCoveragePageSchema} from '@camery/ir/editorial-compliance-coverage';
import {EditorialWaiverContextSchema,EditorialWaiveReceiptSchema} from '@camery/ir/editorial-waiver';
import {EditorialResolutionContextSchema,EditorialResolveReceiptSchema} from '@camery/ir/editorial-resolution';
import {EditorialComplianceContextSchema,EditorialComplianceReceiptSchema} from '@camery/ir/editorial-compliance';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {EditorialApplication} from './application.js';
import type {EditorialOptions} from './options.js';
import {editorialResponse as response} from './response.js';
import {ScreenplayRecordsModule} from './screenplay-records-http.js';
import {ScreenplayGenerationModule} from './screenplay-generation-http.js';
import {ScreenplayPrepareModule} from './screenplay-prepare-http.js';
import {ScreenplayLedgerModule} from './screenplay-ledger-http.js';
import {ScreenplayLedgerReviewModule} from './screenplay-ledger-review-http.js';
import type {ProjectApplicationOptions} from '../projects/options.js';

const APPLICATION=Symbol('camery.editorial-reader');
const NATIVE_QUALITY_SOURCE=Symbol('camery.native-quality-source');
@Controller('api/v1/projects/:projectId/editorial')
class EditorialController{
  constructor(@Inject(APPLICATION) private readonly application:EditorialApplication,@Inject(NATIVE_QUALITY_SOURCE) private readonly nativeQualitySource:EditorialNativeQualitySourceApplication){}
  @Get('quality-native-source-capabilities') @RequireAccess('project:read')
  qualityNativeSourceCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(QualityNativeSourceCapabilitiesSchema,()=>this.nativeQualitySource.capabilities({subject:request.principal,projectId}));}
  @Post('quality-native-source') @RequireAccess('project:read')
  qualityNativeSourceRead(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(QualityNativeSourceResultSchema,()=>this.nativeQualitySource.source({subject:request.principal,projectId,command}));}
  @Get('compliance-native-source-capabilities') @RequireAccess('project:read')
  complianceNativeSourceCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(ComplianceNativeSourceCapabilitiesSchema,()=>this.nativeQualitySource.capabilities({subject:request.principal,projectId}));}
  @Post('compliance-native-source') @RequireAccess('project:read')
  complianceNativeSourceRead(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ComplianceNativeSourceResultSchema,()=>this.nativeQualitySource.complianceSource({subject:request.principal,projectId,command}));}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(EditorialCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Get('run-catalog-capabilities') @RequireAccess('project:read')
  catalogCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(EditorialRunCatalogCapabilitiesSchema,()=>this.application.catalogCapabilities({subject:request.principal,projectId}));}
  @Post('run-catalog') @RequireAccess('project:read')
  catalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialRunCatalogPageSchema,()=>this.application.catalog({subject:request.principal,projectId,command}));}
  @Post('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialHeaderSchema,()=>this.application.header({subject:request.principal,projectId,command}));}
  @Post('page') @RequireAccess('project:read')
  page(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialPageSchema,()=>this.application.page({subject:request.principal,projectId,command}));}
  @Post('quality-consumption') @RequireAccess('project:read')
  qualityConsumption(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialQualityConsumptionSchema,()=>this.application.qualityConsumption({subject:request.principal,projectId,command}));}
  @Post('quality-native-consumption') @RequireAccess('project:read')
  nativeQualityConsumption(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialNativeConsumptionSchema,()=>this.application.nativeQualityConsumption({subject:request.principal,projectId,command}));}
  @Post('compliance-review-coverage') @RequireAccess('project:read')
  complianceReviewCoverage(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialComplianceCoveragePageSchema,()=>this.application.complianceReviewCoverage({subject:request.principal,projectId,command}));}
  @Post('compliance-native-review-coverage') @RequireAccess('project:read')
  nativeComplianceReviewCoverage(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialNativeComplianceCoveragePageSchema,()=>this.application.nativeComplianceReviewCoverage({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
  @Post('finding-source') @RequireAccess('project:read')
  findingSource(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialFindingSourcePageSchema,()=>this.application.findingSource({subject:request.principal,projectId,command}));}
  @Post('compliance-record') @RequireAccess('project:read')
  complianceRecord(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialComplianceRecordSchema,()=>this.application.complianceRecord({subject:request.principal,projectId,command}));}
  @Post('compliance-review-finding') @RequireAccess('project:read')
  complianceReviewFinding(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialComplianceReviewFindingSchema,()=>this.application.complianceReviewFinding({subject:request.principal,projectId,command}));}
  @Post('waiver-context') @RequireAccess('project:read')
  waiverContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialWaiverContextSchema,()=>this.application.waiverContext({subject:request.principal,projectId,command}));}
  @Post('waivers') @RequireAccess('candidate:review')
  waive(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialWaiveReceiptSchema,()=>this.application.waive({subject:request.principal,projectId,command}));}
  @Post('resolution-context') @RequireAccess('project:read')
  resolutionContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialResolutionContextSchema,()=>this.application.resolutionContext({subject:request.principal,projectId,command}));}
  @Post('resolutions') @RequireAccess('candidate:review')
  resolve(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialResolveReceiptSchema,()=>this.application.resolve({subject:request.principal,projectId,command}));}
  @Post('compliance-context') @RequireAccess('project:read')
  complianceContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialComplianceContextSchema,()=>this.application.complianceContext({subject:request.principal,projectId,command}));}
  @Post('compliance-reviews') @RequireAccess('candidate:review')
  complianceReview(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(EditorialComplianceReceiptSchema,()=>this.application.complianceReview({subject:request.principal,projectId,command}));}
}
@Module({})
export class EditorialModule{
  static register(tenantId:string,options?:EditorialOptions,identities?:ProjectApplicationOptions['identities']):DynamicModule{if(options&&options.tenantId!==tenantId)throw new Error('Editorial reader tenant mismatch');return {module:EditorialModule,imports:[ScreenplayGenerationModule.register(tenantId,options?.screenplayGenerations,options?.screenplayGenerationDeliveryEnabled===true),ScreenplayRecordsModule.register(tenantId,options?.screenplay,options?.screenplayReviewEnabled===true),ScreenplayPrepareModule.register(tenantId,options,identities),ScreenplayLedgerModule.register(tenantId,options,identities),ScreenplayLedgerReviewModule.register(tenantId,options,identities)],controllers:[EditorialController],providers:[{provide:APPLICATION,useValue:new EditorialApplication(options??{tenantId},identities)},{provide:NATIVE_QUALITY_SOURCE,useValue:new EditorialNativeQualitySourceApplication(tenantId,options,identities)}]};}
}
