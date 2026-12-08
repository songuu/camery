import type {TrendIntakeReceipt} from '@camery/ir/trend-intake';
import {TREND_INTAKE_MCP_TOOL} from './adapters.js';
import {createTrendIntakeHost,type TrendIntakeHostOptions} from './host.js';
import {IntakeError} from './contracts.js';

export type TrendIntakeMcpResult=
  |{isError:false;content:[{type:'text';text:string}];structuredContent:TrendIntakeReceipt}
  |{isError:true;content:[{type:'text';text:string}]};
/** The existing MCP host owns its SDK/transport; this port installs exactly one original tool. */
export interface TrendIntakeMcpRegistry{
  registerTool(definition:typeof TREND_INTAKE_MCP_TOOL,handler:(args:unknown,invocation:unknown)=>Promise<TrendIntakeMcpResult>):{remove():void};
}
export function registerTrendIntakeMcp(registry:TrendIntakeMcpRegistry,options:TrendIntakeHostOptions):{remove():void}{
  const originalSubmit=options.application.submit.bind(options.application);let active=true,removed=false;
  const adapters=createTrendIntakeHost({tenantId:options.tenantId,resolveContext:options.resolveContext.bind(options),application:{submit:(context,input)=>{
    // Removing a tool stops requests still resolving context, but cannot cancel a database write already begun.
    if(!active)throw new IntakeError('INVALID_INPUT','removed tool');return originalSubmit(context,input);
  }}});
  const registered=registry.registerTool(TREND_INTAKE_MCP_TOOL,async(args,invocation):Promise<TrendIntakeMcpResult>=>{
    try{
      if(!active)throw new IntakeError('INVALID_INPUT','removed tool');
      const receipt=await adapters.mcp(args,Object.freeze({transport:'mcp' as const,invocation}));
      return {isError:false,content:[{type:'text',text:JSON.stringify(receipt)}],structuredContent:receipt};
    }catch(problem){return {isError:true,content:[{type:'text',text:JSON.stringify({code:problem instanceof IntakeError?problem.code:'STORAGE_FAILED'})}]};}
  });
  return Object.freeze({remove(){active=false;if(removed)return;registered.remove();removed=true;}});
}
