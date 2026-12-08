import {Body,Controller,HttpCode,Inject,Module,Post,Req,type DynamicModule} from '@nestjs/common';
import {AccessError} from '@camery/access';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {createTrendIntakeHost,type TrendIntakeHostOptions} from './host.js';

const HOST=Symbol('camery.trend-intake.host');
export type TrendIntakeHttpOptions=TrendIntakeHostOptions;
interface Host{tenantId:string;adapters:ReturnType<typeof createTrendIntakeHost>}
@Controller('api/v1/intake')
class TrendIntakeController{
  constructor(@Inject(HOST) private readonly host:Host){}
  @Post('signals') @HttpCode(200) @RequireAccess('authenticated')
  submit(@Req() request:AuthRequest,@Body() body:unknown){
    if(request.principal.tenantId!==this.host.tenantId)throw new AccessError('FORBIDDEN');
    return this.host.adapters.http({body},Object.freeze({transport:'http' as const,principal:request.principal}));
  }
}
/** Importing the module registers a real route; the application includes it only with explicit host options. */
@Module({})
export class TrendIntakeHttpModule{
  static register(options:TrendIntakeHttpOptions):DynamicModule{
    return {module:TrendIntakeHttpModule,controllers:[TrendIntakeController],providers:[{provide:HOST,useValue:{tenantId:options.tenantId,adapters:createTrendIntakeHost(options)}}]};
  }
}
