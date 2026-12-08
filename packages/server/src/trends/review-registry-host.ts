import {z} from 'zod';
import {freeze} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {Name} from '@camery/agents';
import {TrendsError} from './contracts.js';
import {trendDigest} from './data.js';
import {captureTrendReviewHostManifest,type TrendReviewHostManifest} from './review-host.js';
import type {createTrendReviewHost} from './review-host.js';
import {captureTrendReviewRegistration,TrendReviewRegistryPageSchema,TrendReviewRegistryScopeSchema,type TrendReviewTaskRegistry,type TrendReviewRegistration,type TrendReviewRegistryScope} from './review-task-registry.js';

type Execution=Pick<ReturnType<typeof createTrendReviewHost>,'round'|'readDelivery'>;
export interface TrendReviewRegistryHostOptions{
  readonly scope:TrendReviewRegistryScope;readonly registry:TrendReviewTaskRegistry;readonly seeds?:TrendReviewHostManifest;
  readonly pollMs?:number;readonly tasksPerRound?:number;
  runtimeFor(registration:Readonly<TrendReviewRegistration>):Execution|Promise<Execution>;
  deliveryFor(registration:Readonly<TrendReviewRegistration>):ReturnType<Execution['readDelivery']>;
  onFailure?(value:Readonly<{operation:'seed'|'catalog'|'record';taskId?:string;code:string}>):unknown;
}
const Settings=z.strictObject({pollMs:z.int().min(50).max(60000),tasksPerRound:z.int().min(1).max(100)});
function pause(signal:AbortSignal,milliseconds:number):Promise<void>{if(signal.aborted)return Promise.resolve();return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,milliseconds);signal.addEventListener('abort',done,{once:true});});}
/** Match PostgreSQL COLLATE C byte order, including well-formed task names outside ASCII. */
const after=(left:string,right:string)=>Buffer.compare(Buffer.from(left,'utf8'),Buffer.from(right,'utf8'))>0;

/** Discovers saved original plans; a missing or inconsistent row is never replaced with a new paid task. */
export function createTrendReviewRegistryHost(options:TrendReviewRegistryHostOptions){
  const scope=freeze(TrendReviewRegistryScopeSchema.parse(snapshotJson(options.scope,4096))),settings=freeze(Settings.parse(snapshotJson({pollMs:options.pollMs??1000,tasksPerRound:options.tasksPerRound??20},2048)));
  const seeds=options.seeds?captureTrendReviewHostManifest(options.seeds):null;
  if(seeds&&(seeds.tenantId!==scope.tenantId||seeds.projectId!==scope.projectId||seeds.subjectId!==scope.subjectId))throw new TrendsError('INVALID_INPUT','trend review seed registry scope');
  const read=options.registry.read.bind(options.registry),list=options.registry.list.bind(options.registry),put=options.registry.put.bind(options.registry),runtimeFor=options.runtimeFor.bind(options),deliveryFor=options.deliveryFor.bind(options),notifyFailure=options.onFailure?.bind(options);
  const cache=new Map<string,{digest:string;execution:Execution}>(),seedPending=new Set((seeds?.entries??[]).map((_entry,index)=>index));
  let seedCursor=0,afterTaskId:string|undefined,remaining:z.infer<typeof TrendReviewRegistryPageSchema>['items']=[],endOfScan=false,busy=false;
  function bound(input:unknown,taskId:string,expectedDigest?:string){
    const record=captureTrendReviewRegistration(input);
    if(record.tenantId!==scope.tenantId||record.projectId!==scope.projectId||record.subjectId!==scope.subjectId||record.entry.taskId!==taskId||expectedDigest!==undefined&&record.entryDigest!==expectedDigest)throw new TrendsError('STORAGE_FAILED','discovered trend review original registration');
    return record;
  }
  async function execution(record:Readonly<TrendReviewRegistration>){
    const old=cache.get(record.entry.taskId);
    if(old){if(old.digest!==record.entryDigest)throw new TrendsError('CONFIG_CONFLICT','immutable trend review cached plan');cache.delete(record.entry.taskId);cache.set(record.entry.taskId,old);return old.execution;}
    const value=await runtimeFor(record);cache.set(record.entry.taskId,{digest:record.entryDigest,execution:value});
    if(cache.size>20)cache.delete(cache.keys().next().value!);return value;
  }
  async function round(signal?:AbortSignal){
    if(busy)throw new TrendsError('INVALID_INPUT','concurrent trend review registry round');busy=true;
    let visited=0,seedRegistered=0,registered=0,executed=0,completed=0,blocked=0,waiting=0,errors=0,notificationErrors=0;
    const failed=async(operation:'seed'|'catalog'|'record',error:unknown,taskId?:string)=>{errors++;if(notifyFailure)try{await notifyFailure(freeze({operation,...(taskId?{taskId}:{}),code:error instanceof TrendsError?error.code:'STORAGE_FAILED'}));}catch{notificationErrors++;}};
    try{
      // At most one trusted seed write per round; a conflicting seed cannot starve already stored work.
      if(!signal?.aborted&&seeds&&seedPending.size){
        while(!seedPending.has(seedCursor))seedCursor=(seedCursor+1)%seeds.entries.length;
        const index=seedCursor,entry=seeds.entries[index]!;seedCursor=(seedCursor+1)%seeds.entries.length;
        try{if(entry.launch)throw new TrendsError('CONFIG_CONFLICT','public trend review preparation cannot be seeded');const saved=bound(await put({...scope,entry}),entry.taskId);if(trendDigest(saved.entry)!==trendDigest(entry))throw new TrendsError('CONFIG_CONFLICT','trend review seed original body');seedPending.delete(index);seedRegistered++;}
        catch(error){if(error instanceof TrendsError&&['CONFIG_CONFLICT','INVALID_INPUT'].includes(error.code))seedPending.delete(index);if(!signal?.aborted)await failed('seed',error,entry.taskId);}
      }
      while(!signal?.aborted&&visited<settings.tasksPerRound){
        if(!remaining.length){
          if(endOfScan){endOfScan=false;afterTaskId=undefined;break;}
          let page:z.infer<typeof TrendReviewRegistryPageSchema>;
          try{
            page=TrendReviewRegistryPageSchema.parse(snapshotJson(await list({...scope,...(afterTaskId===undefined?{}:{after:afterTaskId})}),32768));
            if(page.items.some((row,index)=>!after(row.taskId,index===0?afterTaskId??'':page.items[index-1]!.taskId))||page.nextAfterTaskId!==null&&(page.items.length!==20||page.nextAfterTaskId!==page.items.at(-1)!.taskId))throw new TrendsError('STORAGE_FAILED','trend review registry catalog order');
          }catch(error){if(!signal?.aborted)await failed('catalog',error);break;}
          if(signal?.aborted)break;
          remaining=[...page.items];afterTaskId=page.nextAfterTaskId??undefined;endOfScan=page.nextAfterTaskId===null;
          if(!remaining.length){endOfScan=false;afterTaskId=undefined;break;}
        }
        const item=remaining.shift()!;visited++;
        try{
          const stored=await read({...scope,taskId:item.taskId});if(signal?.aborted)break;
          if(!stored)throw new TrendsError('STORAGE_FAILED','discovered trend review registration disappeared');
          const record=bound(stored,item.taskId,item.entryDigest),runner=await execution(record);if(signal?.aborted)break;
          const result=await runner.round(signal);registered+=result.registered;executed+=result.executed;completed+=result.completed;blocked+=result.blocked;waiting+=result.waiting;errors+=result.errors;notificationErrors+=result.notificationErrors;
        }catch(error){if(!signal?.aborted)await failed('record',error,item.taskId);}
      }
      return freeze({visited,seedRegistered,registered,executed,completed,blocked,waiting,errors,notificationErrors});
    }finally{busy=false;}
  }
  return Object.freeze({round,async readDelivery(taskId:string){
    let id:string;try{id=Name.parse(snapshotJson(taskId,1024));}catch{throw new TrendsError('INVALID_INPUT','owned trend review task address');}
    const stored=await read({...scope,taskId:id});if(!stored)throw new TrendsError('NOT_FOUND','owned trend review registration');
    // Historical delivery needs actual journal/archive proof, independent of today's source reader or model profile.
    const record=bound(stored,id),delivery=await deliveryFor(record);
    if(delivery.task.tenantId!==scope.tenantId||delivery.task.taskId!==id||delivery.receipt.projectId!==scope.projectId||delivery.receipt.subjectId!==scope.subjectId||trendDigest(delivery.request)!==trendDigest(record.entry.command))throw new TrendsError('STORAGE_FAILED','registered trend review delivery binding');
    return delivery;
  },async run(signal:AbortSignal){
    let rounds=0,errors=0,notificationErrors=0;
    while(!signal.aborted){const result=await round(signal);rounds++;errors+=result.errors;notificationErrors+=result.notificationErrors;await pause(signal,settings.pollMs);}
    return freeze({reason:'stopped' as const,rounds,errors,notificationErrors});
  }});
}
