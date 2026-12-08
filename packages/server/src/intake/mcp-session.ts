import {z} from 'zod';
import {registerTrendIntakeMcp,type TrendIntakeMcpRegistry,type TrendIntakeMcpResult} from './mcp.js';
import type {TrendIntakeHostOptions} from './host.js';
import type {TREND_INTAKE_MCP_TOOL} from './adapters.js';

export const TREND_INTAKE_MCP_VERSION='2025-06-18';
const Id=z.union([z.string().max(128),z.number().int().safe()]);
const Fields=z.record(z.string(),z.unknown());
const Request=z.strictObject({jsonrpc:z.literal('2.0'),id:Id,method:z.string().min(1).max(256),params:Fields.optional()});
const Initialize=z.object({protocolVersion:z.string().min(1).max(128),capabilities:Fields,clientInfo:z.object({name:z.string().min(1).max(256),version:z.string().min(1).max(256)})});
const List=z.strictObject({_meta:Fields.optional()});
const Call=z.strictObject({name:z.string().min(1).max(128),arguments:Fields.default({}),_meta:Fields.optional()});
type RequestId=z.infer<typeof Id>;
type Reply={jsonrpc:'2.0';id:RequestId|null;result:unknown}|{jsonrpc:'2.0';id:RequestId|null;error:{code:number;message:string}};
export function trendIntakeMcpError(id:RequestId|null,code:number,message:string):Reply{return {jsonrpc:'2.0',id,error:{code,message}};}

/** One stdio session, with one original tool and no server-to-client requests or network transport. */
export function createTrendIntakeMcpSession(options:TrendIntakeHostOptions){
  type Tool={definition:typeof TREND_INTAKE_MCP_TOOL;handler:(args:unknown,invocation:unknown)=>Promise<TrendIntakeMcpResult>};
  const tools=new Map<string,Tool>(),seen=new Set<RequestId>();let state:'new'|'initializing'|'ready'|'closed'='new';
  const registry:TrendIntakeMcpRegistry={registerTool(definition,handler){
    if(tools.has(definition.name)||state==='closed')throw new Error('Trend intake MCP tool registration unavailable');
    const tool={definition:structuredClone(definition),handler};tools.set(definition.name,tool);
    return {remove(){if(tools.get(definition.name)===tool)tools.delete(definition.name);}};
  }};
  const registration=registerTrendIntakeMcp(registry,options);
  const close=()=>{state='closed';registration.remove();};
  return Object.freeze({close,async receive(input:unknown):Promise<Reply|null>{
    // A notification can never invoke a write or receive a response, including malformed cancellation notices.
    if(input!==null&&typeof input==='object'&&!Array.isArray(input)){
      const notice=input as Record<string,unknown>;
      if(notice.jsonrpc==='2.0'&&typeof notice.method==='string'&&!Object.hasOwn(notice,'id')){
        if(notice.method==='notifications/initialized'&&state==='initializing'&&(notice.params===undefined||Fields.safeParse(notice.params).success))state='ready';
        // Writes are non-cancellable. A late cancellation cannot erase a committed batch or generate a replacement key.
        return null;
      }
    }
    const parsed=Request.safeParse(input);
    if(!parsed.success){
      const candidate=input!==null&&typeof input==='object'&&!Array.isArray(input)?Id.safeParse((input as Record<string,unknown>).id):null;
      return trendIntakeMcpError(candidate?.success?candidate.data:null,-32600,'Invalid request');
    }
    const {id,method,params}=parsed.data,ok=(result:unknown):Reply=>({jsonrpc:'2.0',id,result});
    if(state==='closed')return trendIntakeMcpError(id,-32000,'Session closed');
    if(seen.has(id))return trendIntakeMcpError(id,-32600,'Request ID already used');
    // Never evict IDs and accidentally allow a second write under an old request ID. Reconnect before this bound.
    if(seen.size>=65536){close();return trendIntakeMcpError(id,-32000,'Session request limit; reconnect');}seen.add(id);
    if(method==='ping')return ok({});
    if(method==='initialize'){
      if(state!=='new')return trendIntakeMcpError(id,-32600,'Session already initialized');
      if(!Initialize.safeParse(params).success)return trendIntakeMcpError(id,-32602,'Invalid initialization parameters');
      state='initializing';return ok({protocolVersion:TREND_INTAKE_MCP_VERSION,capabilities:{tools:{}},serverInfo:{name:'camery-trend-intake',version:'0.1.0'}});
    }
    if(state!=='ready')return trendIntakeMcpError(id,-32000,'Initialization required');
    if(method==='tools/list'){
      if(!List.safeParse(params??{}).success)return trendIntakeMcpError(id,-32602,'Invalid tool list parameters');
      return ok({tools:[...tools.values()].map(tool=>structuredClone(tool.definition))});
    }
    if(method==='tools/call'){
      const call=Call.safeParse(params);if(!call.success)return trendIntakeMcpError(id,-32602,'Invalid tool call parameters');
      const tool=tools.get(call.data.name);if(!tool)return trendIntakeMcpError(id,-32602,'Unknown tool');
      try{return ok(await tool.handler(call.data.arguments,Object.freeze({requestId:id})));}
      catch{return trendIntakeMcpError(id,-32603,'Tool host unavailable');}
    }
    return trendIntakeMcpError(id,-32601,'Method not found');
  }});
}
